"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { RoomCore } from "@/lib/room/engine/core";
import type { CameraFrame } from "@/lib/room/engine/camera";
import { OWNER } from "@/lib/room/site";
import { STILL_AVIF, STILL_JPG } from "@/lib/room/still";
import "./intro-tour.css";

/*
  The entrance. While the room streams in, the screen is dark: the Blender still barely shows
  through, drifting, and the name resolves letter by letter as the bytes arrive (the letters are
  the progress bar; the hairline under them is the same number). When the room is ready the
  camera starts a little way into the room, facing the desk lamp, in the dark; the lamp flickers
  on (a pool of light opening in the dark layer where the lamp is on screen), the dark lifts and
  the camera glides back to the landing view. About 3.4 s from ready to rest.

  Nothing has to be clicked. Any move of the visitor's (a mouse move, the wheel, a key, a tap)
  hands the room over at once: the dark goes, and the camera finishes its way home at a normal
  flight's pace (a drag or a walking key takes the camera from there instead). The first real
  gesture (pointerdown or a key: the ones browsers count as activation) also lets the sound in.
  Reduced motion: no flight and no flicker; the dark goes at once and the name stays 1.6 s (any input hands over sooner).
*/

type Phase = "loading" | "playing" | "done";

/** ms after ready. */
const T = {
  flightAt: 650,
  flight: 2.7,
  liftFrom: 820,
  liftTo: 2600,
  nameOut: 2300,
  done: 3400,
};
/** The lamp coming on: [ms, brightness 0..1]. A held step between keys, like a bad contact. */
const FLICKER: ReadonlyArray<readonly [number, number]> = [
  [0, 0],
  [140, 0],
  [180, 0.85],
  [240, 0.12],
  [330, 0.7],
  [380, 0.05],
  [520, 1],
];
/** The dark (rgb), one step bluer than black, the room's night. */
const DARK = "5, 8, 14";

function flickerAt(ms: number): number {
  let v = 0;
  for (const [t, k] of FLICKER) if (ms >= t) v = k;
  return v;
}

const easeInOut = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** The entrance's first pose: a metre into the room along the landing view, turned to the lamp. */
function startFrame(core: RoomCore): CameraFrame | null {
  const home = core.frame("home");
  const lamp = core.frame("lamp");
  if (!home || !lamp) return null;
  const [px, py, pz] = home.position;
  const dx = home.target[0] - px;
  const dy = home.target[1] - py;
  const dz = home.target[2] - pz;
  const len = Math.hypot(dx, dy, dz) || 1;
  const k = 1.05 / len;
  return {
    position: [px + dx * k, py + dy * k * 0.3 - 0.06, pz + dz * k],
    target: lamp.target,
    fov: 33,
  };
}

const MOVE_KEYS = new Set(["KeyW", "KeyA", "KeyS", "KeyD", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]);

export default function Intro({ core, onEnter }: { core: RoomCore | null; onEnter: () => void }) {
  const router = useRouter();
  const [phase, setPhase] = useState<Phase>("loading");
  const [error, setError] = useState<string | null>(null);
  const [lit, setLit] = useState(0);
  const [stillOk, setStillOk] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  const dark = useRef<HTMLDivElement>(null);
  const rule = useRef<HTMLDivElement>(null);
  const pct = useRef<HTMLSpanElement>(null);
  const handed = useRef(false);
  const takeover = useRef<(e: Event) => void>(() => undefined);
  const onEnterRef = useRef(onEnter);
  useEffect(() => {
    onEnterRef.current = onEnter;
  }, [onEnter]);

  const letters = Array.from(OWNER);

  // loading: honest progress, the letters and the hairline
  useEffect(() => {
    if (!core) return;
    const offs = [
      core.events.on("progress", (p) => {
        const k = Math.min(1, p.overall);
        rule.current?.style.setProperty("--p", String(k));
        if (pct.current) pct.current.textContent = `Loading, ${Math.round(k * 100)}%`;
        const n = Math.floor(k * (letters.length + 1));
        window.setTimeout(() => setLit((l) => Math.max(l, n)), 0);
      }),
      core.events.on("ready", () => window.setTimeout(() => setPhase((s) => (s === "loading" ? "playing" : s)), 0)),
      core.events.on("error", (e) => window.setTimeout(() => setError(e.message), 0)),
    ];
    return () => offs.forEach((off) => off());
  }, [core, letters.length]);

  // the first real gesture lets the sound in (an AudioContext may only start on one)
  useEffect(() => {
    if (!core) return;
    const unlock = (e: Event) => {
      if (e instanceof KeyboardEvent && (e.ctrlKey || e.metaKey || e.altKey)) return;
      if (e.target instanceof Element && e.target.closest(".intro-pages")) return;
      core.audio.enter();
      off();
    };
    const off = () => {
      window.removeEventListener("pointerdown", unlock, true);
      window.removeEventListener("keydown", unlock, true);
    };
    window.addEventListener("pointerdown", unlock, true);
    window.addEventListener("keydown", unlock, true);
    return off;
  }, [core]);

  // the entrance itself
  useEffect(() => {
    if (phase !== "playing" || !core) return;
    const el = dark.current;
    const host = root.current;
    const reduced = core.reducedMotion;
    let raf = 0;
    let over = false;
    let flying = false;
    let flightDone = false;
    const timers: number[] = [];
    const t0 = performance.now();
    rule.current?.style.setProperty("--p", "1");

    const hand = () => {
      if (handed.current) return;
      handed.current = true;
      onEnterRef.current();
    };
    const finish = () => {
      if (over) return;
      over = true;
      cancelAnimationFrame(raf);
      timers.forEach((t) => window.clearTimeout(t));
      offFrame();
      hand();
      if (host) host.dataset.out = "1";
      timers.push(window.setTimeout(() => setPhase("done"), 700));
    };

    // the light pool follows the lamp on screen while the camera moves
    const lamp = { x: 0.5, y: 0.45, r: 0.2 };
    const offFrame = core.onFrame(() => {
      const b = core.screenBox("lamp");
      if (!b || !host) return;
      const W = host.clientWidth || 1;
      const H = host.clientHeight || 1;
      lamp.x = (b.x0 + b.x1) / 2 / W;
      lamp.y = (b.y0 + b.y1 * 2) / 3 / H;
      lamp.r = Math.max(0.1, Math.min(0.3, (Math.max(b.x1 - b.x0, b.y1 - b.y0) / Math.max(W, H)) * 2.2));
    });

    const paint = (light: number, lift: number) => {
      if (!el) return;
      // the dark, with a warm hole where the lamp is; `lift` takes the whole layer away
      const r = lamp.r * (0.5 + 0.8 * light);
      const a = 1 - 0.92 * light;
      el.style.opacity = String(1 - lift);
      el.style.background =
        `radial-gradient(circle at ${(lamp.x * 100).toFixed(2)}% ${(lamp.y * 100).toFixed(2)}%, ` +
        `rgba(255, 176, 96, ${(0.1 * light).toFixed(3)}) 0, ` +
        `rgba(${DARK}, ${a.toFixed(3)}) ${(r * 35).toFixed(1)}vmax, ` +
        `rgba(${DARK}, ${(a + (1 - a) * 0.6).toFixed(3)}) ${(r * 100).toFixed(1)}vmax, ` +
        `rgba(${DARK}, 1) ${(r * 200).toFixed(1)}vmax)`;
    };

    if (reduced) {
      paint(1, 0);
      if (el) {
        el.style.transition = "opacity 0.4s linear";
        requestAnimationFrame(() => (el.style.opacity = "0"));
      }
      timers.push(window.setTimeout(finish, 1600)); // no motion: the name just stays a moment
    } else {
      const start = startFrame(core);
      if (start) core.placeAt(start);
      paint(0, 0);
      const step = () => {
        const ms = performance.now() - t0;
        const lift = easeInOut((ms - T.liftFrom) / (T.liftTo - T.liftFrom));
        paint(flickerAt(ms), lift);
        if (!flying && ms >= T.flightAt) {
          flying = true;
          void core.show("home", T.flight).then(() => (flightDone = true));
        }
        if (ms >= T.nameOut && host) host.dataset.name = "out";
        if (ms >= T.done) finish();
        else raf = requestAnimationFrame(step);
      };
      raf = requestAnimationFrame(step);
    }

    // the visitor takes over: the dark goes now, the camera finishes its way home briskly
    let travel = 0;
    let last: { x: number; y: number } | null = null;
    takeover.current = (e: Event) => {
      if (over) return;
      if (e.target instanceof Element && e.target.closest(".intro-pages")) return;
      if (e.type === "pointermove") {
        const p = e as PointerEvent;
        if (p.pointerType !== "mouse") return;
        if (last) travel += Math.hypot(p.clientX - last.x, p.clientY - last.y);
        last = { x: p.clientX, y: p.clientY };
        if (travel < 40) return;
      }
      const walkKey = e instanceof KeyboardEvent && MOVE_KEYS.has(e.code);
      if (!reduced && !flightDone && !walkKey) void core.show("home");
      if (el) {
        el.style.transition = "opacity 0.3s ease-out";
        el.style.opacity = "0";
      }
      finish();
    };
    const on = (e: Event) => takeover.current(e);
    const kinds = ["pointermove", "pointerdown", "wheel", "keydown", "touchstart"] as const;
    for (const k of kinds) window.addEventListener(k, on, { capture: true, passive: true });
    return () => {
      for (const k of kinds) window.removeEventListener(k, on, { capture: true });
      cancelAnimationFrame(raf);
      timers.forEach((t) => window.clearTimeout(t));
      offFrame();
    };
  }, [phase, core, letters.length]);

  if (phase === "done") return null;
  return (
    <div ref={root} className="intro" data-phase={phase} data-error={error ? "1" : undefined}>
      <div ref={dark} className="intro-dark" aria-hidden="true">
        {stillOk && phase === "loading" && (
          <picture>
            <source srcSet={STILL_AVIF} type="image/avif" />
            <img className="intro-still" src={STILL_JPG} alt="" decoding="async" onError={() => setStillOk(false)} />
          </picture>
        )}
      </div>
      <div className="intro-body">
        <h1 className="intro-name" aria-label={OWNER}>
          <span className="intro-echo" aria-hidden="true">
            {OWNER}
          </span>
          <span className="intro-main" aria-hidden="true">
            {letters.map((ch, i) => (
              <span key={i} data-on={phase !== "loading" || i < lit ? "1" : undefined}>
                {ch}
              </span>
            ))}
          </span>
        </h1>
        <div className="intro-rule" ref={rule}>
          <i />
        </div>
        <span className="intro-status" role="status" aria-live="polite">
          {error ? (
            `The room could not load (${error}).`
          ) : phase === "loading" ? (
            <span ref={pct}>Loading</span>
          ) : (
            "The room is ready"
          )}
        </span>
      </div>
      <button
        type="button"
        className="intro-pages"
        onClick={(e) => {
          e.stopPropagation();
          router.push("/home");
        }}
      >
        Just the pages, please
      </button>
    </div>
  );
}
