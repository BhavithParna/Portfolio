"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { COLS, ROWS, type Scene } from "@/lib/builds/ascii";
import { MONO_FAMILY } from "@/lib/fonts";
import { paintCells, penFor } from "./paint";
import { isPaused, onPause, Player } from "./player";
import styles from "./ScenePlayer.module.css";

type Props = {
  scene: Scene;
  /** frames a second, at most 30; mechanical scenes look better at 12-15 */
  fps?: number;
  /** hold the frame at this time (s) instead of playing */
  at?: number;
  /** false: hold the scene's still; it plays on from there */
  playing?: boolean;
  className?: string;
  style?: CSSProperties;
};

/** One scene, live, as wide as its container. Under reduced motion or the page's pause, a still that a press moves on. */
export default function ScenePlayer({ scene, fps = 30, at, playing = true, className, style }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const [pressable] = useState(() => {
    try {
      return Boolean(scene.create().press);
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (host.current) return play(host.current, scene, Math.min(30, Math.max(1, fps)), playing ? at : scene.still);
  }, [scene, fps, at, playing]);

  return (
    <div
      ref={host}
      role="img"
      aria-label={scene.alt}
      tabIndex={pressable ? 0 : undefined}
      className={className ? `${styles.scene} ${className}` : styles.scene}
      style={style}
    >
      <canvas aria-hidden="true" />
    </div>
  );
}

function play(host: HTMLElement, scene: Scene, fps: number, at: number | undefined): () => void {
  const canvas = host.querySelector("canvas");
  const ctx = canvas?.getContext("2d");
  if (!canvas || !ctx) return () => {};

  const player = new Player(scene);
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  const coarse = window.matchMedia("(pointer: coarse)");
  let cw = 0;
  let begun = false,
    seen = false,
    gone = false;
  let raf = 0,
    last = 0,
    owed = 0;

  /* ─── Drawing ─── */
  const measure = () => {
    const w = host.clientWidth,
      h = host.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(coarse.matches ? 1.5 : 2, window.devicePixelRatio || 1);
    const room = Math.min(w / COLS, h / (ROWS * 2)) * dpr;
    // whole pixels per cell, unless that would leave the picture noticeably small
    const whole = Math.floor(room + 0.01);
    cw = whole / room > 0.92 ? whole : room;
    canvas.width = Math.round(cw * COLS);
    canvas.height = Math.round(cw * ROWS * 2);
    // shown at its exact size, on whole pixels, or it would be resampled
    canvas.style.width = `${canvas.width / dpr}px`;
    canvas.style.height = `${canvas.height / dpr}px`;
    canvas.style.left = `${Math.max(0, Math.floor((w * dpr - canvas.width) / 2)) / dpr}px`;
    canvas.style.top = `${Math.max(0, Math.floor((h * dpr - canvas.height) / 2)) / dpr}px`;
    paint();
  };
  const paint = () => {
    if (!cw || !begun) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    paintCells(penFor(ctx, cw, MONO_FAMILY), player.grid.cells);
  };
  const begin = () => {
    if (begun) return;
    begun = true;
    player.skip(at ?? scene.still);
    paint();
    host.dataset.ready = "";
  };

  /* ─── The clock ─── */
  const still = () => at !== undefined || reduced.matches || isPaused();
  const frame = (now: number) => {
    raf = requestAnimationFrame(frame);
    // a long gap (a busy page, a slept laptop) is not made up for
    owed += Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (owed < 1 / fps - 0.004) return;
    player.advance(Math.min(0.1, owed));
    owed = 0;
    // a scene that has failed keeps its last good frame
    if (player.alive) paint();
    else update();
  };
  const update = () => {
    const run = begun && seen && !gone && !document.hidden && !still() && player.alive;
    if (run === (raf !== 0)) return;
    if (run) {
      last = performance.now();
      owed = 0;
      raf = requestAnimationFrame(frame);
    } else {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };

  /* ─── Pointer, press ─── */
  const cell = (e: MouseEvent) => {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * COLS - 0.5, y: ((e.clientY - r.top) / r.height) * ROWS - 0.5 };
  };
  const press = (x: number, y: number) => {
    if (!begun) return;
    player.press(x, y);
    if (!still()) return;
    player.skip(1.2);
    if (player.alive) paint();
  };
  const onPoint = (e: PointerEvent) => {
    player.input.pointer = cell(e);
  };
  const onLeave = () => {
    player.input.pointer = null;
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerType === "touch") onLeave();
  };
  const onClick = (e: MouseEvent) => {
    const c = e.detail === 0 ? { x: COLS / 2, y: ROWS / 2 } : cell(e);
    press(c.x, c.y);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    if (!e.repeat) press(COLS / 2, ROWS / 2);
  };

  const off = new AbortController();
  const { signal } = off;
  host.addEventListener("pointermove", onPoint, { signal });
  host.addEventListener("pointerdown", onPoint, { signal });
  host.addEventListener("pointerup", onUp, { signal });
  host.addEventListener("pointerleave", onLeave, { signal });
  host.addEventListener("pointercancel", onLeave, { signal });
  if (player.pressable) {
    host.addEventListener("click", onClick, { signal });
    host.addEventListener("keydown", onKey, { signal });
  }
  document.addEventListener("visibilitychange", update, { signal });
  reduced.addEventListener("change", update, { signal });
  const offPause = onPause(update);

  const io = new IntersectionObserver((list) => {
    seen = list[list.length - 1].isIntersecting;
    update();
  });
  const ro = new ResizeObserver(measure);
  const load = document.fonts.load(`500 16px ${MONO_FAMILY}`).catch(() => []);
  void load.then(() => {
    if (gone) return;
    begin();
    ro.observe(host);
    io.observe(host);
  });

  return () => {
    gone = true;
    cancelAnimationFrame(raf);
    off.abort();
    offPause();
    io.disconnect();
    ro.disconnect();
    delete host.dataset.ready;
  };
}
