"use client";

import Image from "next/image";
import { Mesh, Program, Renderer, Texture, Triangle } from "ogl";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { onVelocity } from "@/components/edition/velocity";
import { prefersReducedMotion } from "@/components/edition/lenis";
import { smearFragment, smearVertex } from "./smear.glsl";

/*
  The About portrait: a next/image that is always there, and over it a WebGL canvas
  that smears the photo with scroll speed, phase kicks, a split into three exposures,
  and a local drag under the pointer. The canvas fades in only once the texture is up,
  so the frame is never empty; without WebGL, under reduced motion, or after a lost
  context there is no canvas and the handle does nothing.

  The clock is the shared velocity ticker, subscribed only while the frame is on
  screen; a frame is drawn only when an input changed or a decay is still running.
*/

export type SmearHandle = {
  /** absolute amounts, each 0..1; omitted keys keep their value */
  set(v: { smear?: number; split?: number }): void;
  /** a short extra smear that decays to 0 in about 0.6s; strength 0..1, default 0.6 */
  kick(strength?: number): void;
  /** pointer position inside the frame, 0..1 each (from the top left); null when it leaves */
  pointer(pos: { x: number; y: number } | null): void;
  /** true: stop all per-frame work and drawing (the frame is closed); false: wake and redraw */
  sleep(on: boolean): void;
};

/**
  onError fires if the photo fails to load; the image is then hidden (no
  broken-image glyph) and the root carries data-error.
*/
type Props = { src: string; alt: string; className?: string; onError?: () => void };

/** smear per px/frame of scroll speed: an ordinary wheel flick (~30) reaches about 0.5 */
const VELOCITY_K = 1 / 60;
const KICK_S = 0.6;
/** pointer drag: gain on movement (uv per uv moved), longest drag, settle time constant */
const DRAG_GAIN = 2.2;
const DRAG_MAX = 0.12;
const DRAG_TAU = 0.1; // e^-4 left after 0.4s
const TILT = (12 * Math.PI) / 180;

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

export const Smear = forwardRef<SmearHandle, Props>(function Smear({ src, alt, className, onError }, ref) {
  const rootRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const api = useRef<SmearHandle | null>(null);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  // a failed photo: hide it (no broken-image glyph) and say so on the root
  const fail = useRef(() => {
    const img = imgRef.current;
    if (img) img.style.visibility = "hidden";
    rootRef.current?.setAttribute("data-error", "");
    onErrorRef.current?.();
  });
  useEffect(() => {
    // it may have failed before hydration attached the handler
    const img = imgRef.current;
    if (img && img.complete && img.naturalWidth === 0 && img.currentSrc) fail.current();
  }, [src]);

  useImperativeHandle(
    ref,
    () => ({
      set: (v) => api.current?.set(v),
      kick: (s) => api.current?.kick(s),
      pointer: (p) => api.current?.pointer(p),
      sleep: (on) => api.current?.sleep(on),
    }),
    [],
  );

  useEffect(() => {
    const root = rootRef.current;
    const img = imgRef.current;
    if (!root || !img || prefersReducedMotion()) return;

    // probe first, so a browser without WebGL just keeps the image (and ogl logs nothing)
    const canvas = document.createElement("canvas");
    const attrs: WebGLContextAttributes = { alpha: false, antialias: false, depth: false, premultipliedAlpha: false };
    let renderer: Renderer;
    try {
      if (!(canvas.getContext("webgl2", attrs) || canvas.getContext("webgl", attrs))) return;
      renderer = new Renderer({ canvas, dpr: Math.min(window.devicePixelRatio || 1, 2), ...attrs });
    } catch {
      return;
    }
    const gl = renderer.gl;
    if (!gl) return;

    canvas.setAttribute("aria-hidden", "true");
    Object.assign(canvas.style, {
      position: "absolute",
      inset: "0",
      width: "100%",
      height: "100%",
      display: "block",
      opacity: "0",
      transition: "opacity 0.3s ease",
      pointerEvents: "none",
    });

    const taps = window.matchMedia("(max-width: 899px)").matches ? 12 : 24;
    const texture = new Texture(gl, {
      // mips keep the downscaled photo as clean as the <img> under it (WebGL1 falls back to linear)
      generateMipmaps: true,
      minFilter: gl.LINEAR_MIPMAP_LINEAR,
      magFilter: gl.LINEAR,
      wrapS: gl.CLAMP_TO_EDGE,
      wrapT: gl.CLAMP_TO_EDGE,
    });
    const geometry = new Triangle(gl);
    const program = new Program(gl, {
      vertex: smearVertex,
      fragment: `#define TAPS ${taps}\n${smearFragment}`,
      uniforms: {
        uTex: { value: texture },
        uCover: { value: [1, 1] },
        uAspect: { value: 1 },
        uSmear: { value: 0 },
        uSplit: { value: 0 },
        uDir: { value: [Math.cos(TILT), Math.sin(TILT)] },
        uPtr: { value: [0.5, 0.5] },
        uDrag: { value: [0, 0] },
      },
    });
    const mesh = new Mesh(gl, { geometry, program });
    root.appendChild(canvas);

    // inputs
    let base = 0;
    let split = 0;
    let vel = 0;
    let kickAmt = 0;
    let kickT = 0; // time the current kick started (ms)
    let ptr: { x: number; y: number } | null = null;
    let lastPtr: { x: number; y: number } | null = null;
    let drag: [number, number] = [0, 0];

    let ready = false; // texture uploaded and first frame drawn
    let visible = false;
    let asleep = false; // put to sleep by the owner (the frame is closed)
    let dirty = true;
    let dead = false;
    let lastFrame = performance.now();
    let unsubscribe: (() => void) | null = null;

    // the cover scale, so a non-square photo or frame still fills without stretching
    const fit = () => {
      const iw = img.naturalWidth || 1;
      const ih = img.naturalHeight || 1;
      const w = root.clientWidth || 1;
      const h = root.clientHeight || 1;
      const ia = iw / ih;
      const fa = w / h;
      program.uniforms.uCover.value = fa > ia ? [1, ia / fa] : [fa / ia, 1];
      program.uniforms.uAspect.value = fa;
    };

    const resize = () => {
      renderer.setSize(root.clientWidth, root.clientHeight);
      fit();
      dirty = true;
      // setSize clears the canvas: draw now so a blank frame is never presented
      if (ready && !dead && !asleep) {
        renderer.render({ scene: mesh });
        dirty = false;
      }
    };

    const kickNow = (now: number) => {
      if (kickAmt <= 0) return 0;
      const t = (now - kickT) / 1000 / KICK_S;
      if (t >= 1) {
        kickAmt = 0;
        return 0;
      }
      return kickAmt * (1 - t) * (1 - t);
    };

    const frame = (v: number) => {
      if (dead || !ready || !visible || asleep) return;
      const now = performance.now();
      const dt = Math.min(0.1, (now - lastFrame) / 1000);
      lastFrame = now;

      // pointer: movement adds to the drag; it settles back to 0 when still or gone
      if (ptr && lastPtr) {
        drag[0] += (ptr.x - lastPtr.x) * DRAG_GAIN;
        drag[1] -= (ptr.y - lastPtr.y) * DRAG_GAIN; // uv y is up
      }
      lastPtr = ptr ? { ...ptr } : null;
      const decay = Math.exp(-dt / DRAG_TAU);
      drag[0] *= decay;
      drag[1] *= decay;
      const dl = Math.hypot(drag[0], drag[1]);
      if (dl > DRAG_MAX) drag = [(drag[0] / dl) * DRAG_MAX, (drag[1] / dl) * DRAG_MAX];
      if (Math.hypot(drag[0], drag[1]) < 0.0004) drag = [0, 0];

      const k = kickNow(now);
      const smear = clamp01(base + Math.abs(v) * VELOCITY_K + k);
      const u = program.uniforms;
      const moving = k > 0 || drag[0] !== 0 || drag[1] !== 0;
      const dragShown = u.uDrag.value[0] !== drag[0] || u.uDrag.value[1] !== drag[1];
      if (!dirty && !moving && !dragShown && smear === u.uSmear.value && split === u.uSplit.value && v === vel) return;
      vel = v;
      u.uSmear.value = smear;
      u.uSplit.value = split;
      u.uDrag.value = [drag[0], drag[1]];
      if (ptr) u.uPtr.value = [ptr.x, 1 - ptr.y];
      renderer.render({ scene: mesh });
      dirty = false;
    };

    const wake = () => {
      if (dead || !ready || !visible || asleep || unsubscribe) return;
      lastFrame = performance.now();
      dirty = true;
      unsubscribe = onVelocity(frame);
    };
    const sleep = () => {
      unsubscribe?.();
      unsubscribe = null;
    };

    const io = new IntersectionObserver((entries) => {
      visible = entries[entries.length - 1].isIntersecting;
      if (visible) wake();
      else sleep();
    });
    const ro = new ResizeObserver(resize);

    let fadeRaf = 0;
    const onLoad = () => start();
    const start = () => {
      if (dead) return;
      try {
        texture.image = img;
        resize();
        renderer.render({ scene: mesh }); // uploads the texture
      } catch {
        teardown(); // the plain image stays
        return;
      }
      ready = true;
      fadeRaf = requestAnimationFrame(() => {
        if (dead) return;
        void canvas.offsetWidth; // commit opacity 0 first, so the 0.3s fade runs
        canvas.style.opacity = "1";
      });
      ro.observe(root);
      io.observe(root);
    };

    api.current = {
      set: ({ smear, split: s }) => {
        if (smear !== undefined) base = clamp01(smear);
        if (s !== undefined) split = clamp01(s);
      },
      kick: (strength = 0.6) => {
        const now = performance.now();
        const s = clamp01(strength);
        if (s >= kickNow(now)) {
          kickAmt = s;
          kickT = now;
        }
      },
      pointer: (pos) => {
        ptr = pos ? { x: clamp01(pos.x), y: clamp01(pos.y) } : null;
        if (ptr && !lastPtr) lastPtr = { ...ptr };
      },
      sleep: (on) => {
        if (on === asleep) return;
        asleep = on;
        if (on) {
          sleep();
          return;
        }
        // wake: drop stale motion, then redraw on the next tick
        kickAmt = 0;
        drag = [0, 0];
        lastPtr = null;
        dirty = true;
        wake();
      },
    };

    const teardown = () => {
      if (dead) return;
      dead = true;
      api.current = null;
      sleep();
      io.disconnect();
      ro.disconnect();
      cancelAnimationFrame(fadeRaf);
      img.removeEventListener("load", onLoad);
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.remove();
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      teardown();
    };
    canvas.addEventListener("webglcontextlost", onLost);

    // start after teardown exists, so a failed upload can fall back to the image
    if (img.complete && img.naturalWidth > 0) start();
    else img.addEventListener("load", onLoad, { once: true });

    return () => {
      const lost = gl.isContextLost();
      teardown();
      if (!lost) {
        program.remove();
        geometry.remove();
        gl.deleteTexture(texture.texture);
        gl.getExtension("WEBGL_lose_context")?.loseContext();
      }
    };
  }, [src]);

  return (
    <div
      ref={rootRef}
      className={className}
      style={{ position: "relative", width: "100%", aspectRatio: "1 / 1", overflow: "hidden" }}
    >
      <Image
        ref={imgRef}
        src={src}
        alt={alt}
        fill
        sizes="(min-width: 900px) 40vw, 76vw"
        loading="eager"
        style={{ objectFit: "cover" }}
        onError={() => fail.current()}
      />
    </div>
  );
});
