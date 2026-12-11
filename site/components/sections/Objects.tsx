"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import gsap from "gsap";
import { onVelocity } from "../edition/velocity";
import { createObjectsScene, layoutFor, maskFor, type Measured, type ObjectsScene } from "./objectsScene";

/*
  The About stage's 3D layer: a transparent canvas filling its parent, behind the text, that
  plays the six objects from the section's scroll progress (see objectsScene.ts). One clock
  (gsap.ticker); it draws only while on screen and something moves. Under reduced motion or
  without WebGL it renders an empty layer and the handle does nothing: the stage shows the
  still picture instead.
*/

export type ObjectsHandle = {
  /** section scroll progress 0..1; call on every scroll update and once on mount */
  update(progress: number): void;
  /** pointer position over the stage, 0..1 each; null when it leaves */
  pointer(pos: { x: number; y: number } | null): void;
};

function webglOk() {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") ?? c.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return !!gl;
  } catch {
    return false;
  }
}

export const Objects = forwardRef<ObjectsHandle, { className?: string }>(function Objects({ className }, ref) {
  const root = useRef<HTMLDivElement>(null);
  const scene = useRef<ObjectsScene | null>(null);
  const last = useRef<{ p: number | null; pointer: { x: number; y: number } | null }>({ p: null, pointer: null });
  const wake = useRef<() => void>(() => {});

  useImperativeHandle(
    ref,
    () => ({
      update(p) {
        last.current.p = p;
        scene.current?.setProgress(p);
        wake.current();
      },
      pointer(pos) {
        last.current.pointer = pos;
        scene.current?.pointer(pos);
        wake.current();
      },
    }),
    [],
  );

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !webglOk()) return;

    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, { width: "100%", height: "100%", display: "block" });
    el.appendChild(canvas);

    let s: ObjectsScene;
    try {
      s = createObjectsScene(canvas);
    } catch {
      canvas.remove();
      return;
    }
    scene.current = s;
    if (last.current.p !== null) s.setProgress(last.current.p);
    s.pointer(last.current.pointer);

    let live = true;
    let onScreen = true;
    let running = false;
    let lastT = 0;

    const tick = () => {
      const now = performance.now();
      const dt = lastT ? (now - lastT) / 1000 : 1 / 60;
      lastT = now;
      const moving = s.frame(dt);
      if (!moving || !onScreen || document.hidden) stop();
    };
    function start() {
      if (!live || running || !onScreen || document.hidden) return;
      running = true;
      lastT = 0;
      gsap.ticker.add(tick);
    }
    function stop() {
      if (!running) return;
      running = false;
      gsap.ticker.remove(tick);
    }
    wake.current = start;

    // the stage's own layout, measured: the CSS breakpoint, the text column, the stage's gap and
    // padding, and the masthead (fixed at the top, so its bottom is a y on the pinned stage)
    const mq = window.matchMedia("(min-width: 900px)");
    const stage = el.parentElement;
    const textEl = () => stage?.querySelector<HTMLElement>(".ab-text") ?? null;
    const measure = (): Measured | null => {
      const t = textEl();
      if (!stage || !t) return null;
      const r = el.getBoundingClientRect();
      const tr = t.getBoundingClientRect();
      const cs = getComputedStyle(stage);
      const px = (v: string) => parseFloat(v) || 0;
      const mh = document.querySelector(".mh")?.getBoundingClientRect().bottom ?? 0;
      return {
        wide: mq.matches,
        text: { x0: tr.left - r.left, x1: tr.right - r.left, y0: tr.top - r.top, y1: tr.bottom - r.top },
        mh: Math.max(0, mh),
        gap: px(cs.columnGap),
        pad: { t: px(cs.paddingTop), r: px(cs.paddingRight), b: px(cs.paddingBottom), l: px(cs.paddingLeft) },
      };
    };
    const size = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      const meas = measure();
      s.resize(w, h, window.devicePixelRatio || 1, meas);
      const m = maskFor(layoutFor(w, h, false, meas));
      el.style.maskImage = m.image;
      el.style.webkitMaskImage = m.image;
      el.style.maskComposite = m.composite;
      el.style.setProperty("-webkit-mask-composite", m.composite === "intersect" ? "source-in" : "source-over");
      start();
    };
    const ro = new ResizeObserver(size);
    ro.observe(el);
    const t0 = textEl();
    if (t0) ro.observe(t0);
    mq.addEventListener("change", size);
    window.addEventListener("resize", size);
    size();

    const io = new IntersectionObserver(([e]) => {
      onScreen = e.isIntersecting;
      if (onScreen) start();
      else stop();
    });
    io.observe(el);

    const vis = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", vis);

    const offVel = onVelocity((v) => {
      s.velocity(v);
      if (Math.abs(v) > 0.5) start();
    });

    s.ready.then(start, () => {
      // the file failed: leave an empty layer rather than a broken one
      if (live) canvas.remove();
    });

    return () => {
      live = false;
      stop();
      wake.current = () => {};
      offVel();
      document.removeEventListener("visibilitychange", vis);
      io.disconnect();
      ro.disconnect();
      mq.removeEventListener("change", size);
      window.removeEventListener("resize", size);
      scene.current = null;
      s.dispose();
      canvas.remove();
      el.style.maskImage = "";
      el.style.webkitMaskImage = "";
      el.style.maskComposite = "";
      el.style.removeProperty("-webkit-mask-composite");
    };
  }, []);

  return <div ref={root} className={className} aria-hidden="true" style={{ pointerEvents: "none" }} />;
});
