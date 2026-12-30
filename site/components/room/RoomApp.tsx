"use client";

import { Canvas, type EventManager } from "@react-three/fiber";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { RoomCore } from "@/lib/room/engine/core";
import { OUTSIDE } from "@/lib/room/engine/outside";
import { markArrivalFromRoom } from "@/lib/roomHandoff";
import Chrome from "./Chrome";
import Intro from "./Intro";
import RoomScene from "./RoomScene";
import Sheet from "./Sheet";
import Tour from "./Tour";
import "./room.css";

/*
  The room: one R3F Canvas (created the first time the visitor is on "/", kept afterwards) and
  its overlay UI. Mounted from app/layout.tsx through RoomMount, fixed behind the page content.

  `active` is "the route is /". Off-route the Canvas runs frameloop="never" and every engine
  listener is a no-op; the host is hidden so it cannot show through other pages.

  The window: the engine flies through the glass (engine/outside.ts) while the portfolio's hero
  gradient fades in over the canvas; when the sky fills the picture the app navigates to /home
  with router.push (no reload) and /home fades in over the canvas with its hero already settled
  (lib/roomHandoff.ts). Coming back to "/" (the nav's "The room", or the browser's Back) runs
  the camera move in reverse.
*/

/** Seconds the hero photo takes to come in over the dome (matches nothing else: the dome ghosts only during this). */
const SKY_FADE = 0.3;

/** R3F's pointer events are not used (the engine picks with its own BVH raycaster). */
const noEvents = (): EventManager<HTMLElement> => ({ enabled: false, priority: 0 });

/** Tooling only: development builds, or a production page opened with ?roomdebug. */
function debugAllowed(): boolean {
  if (process.env.NODE_ENV !== "production") return true;
  try {
    return new URLSearchParams(location.search).has("roomdebug");
  } catch {
    return false;
  }
}

declare global {
  interface Window {
    __room?: RoomCore;
  }
}

export default function RoomApp({ active }: { active: boolean }) {
  const router = useRouter();
  const hostRef = useRef<HTMLDivElement>(null);
  const veil = useRef<HTMLDivElement>(null);
  const heroSky = useRef<HTMLImageElement>(null);
  const [core, setCore] = useState<RoomCore | null>(null);
  const [ready, setReady] = useState(false);
  const [entered, setEntered] = useState(false);
  // the tour: the foot's button calls `tourStart`; while the offer or the tour is up (and once a tour
  // has been taken) the chrome keeps its own first-visit hint back (the tour ends with its own line)
  const tourStart = useRef<(() => void) | null>(null);
  const [tourBusy, setTourBusy] = useState(false);
  const [tourTaken, setTourTaken] = useState(false);
  const onTourBusy = useCallback((busy: boolean, took: boolean) => {
    setTourBusy(busy);
    if (took) setTourTaken(true);
  }, []);
  const startTour = useCallback(() => tourStart.current?.(), []);
  const [handoff, setHandoff] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  // the hero photo for the window hand-off: mounted (so fetched) only after the visitor has come in
  const [heroLayer, setHeroLayer] = useState(false);
  const live = (active || handoff) && !hidden;

  const onCore = useCallback((c: RoomCore | null) => {
    setCore(c);
    if (!c) setReady(false);
  }, []);

  // the static splash of app/page.tsx gives way to the room
  useEffect(() => {
    document.documentElement.dataset.room = "on";
    return () => {
      delete document.documentElement.dataset.room;
    };
  }, []);

  useEffect(() => {
    const onVis = () => setHidden(document.hidden);
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  useEffect(() => {
    core?.setActive(active && !hidden);
  }, [core, active, hidden]);

  // back on "/" after leaving through the window: the camera comes back in from the sky
  useEffect(() => {
    if (!active || !core) return;
    if (core.outsideState === "out" || core.outsideState === "going") core.comeInside();
  }, [active, core]);

  useEffect(() => {
    if (!core) return;
    if (debugAllowed()) window.__room = core;
    // events from inside the frame loop update React state one tick later, never in the loop
    const later = (fn: () => void) => window.setTimeout(fn, 0);
    const host = hostRef.current;
    const setVeil = (on: boolean, seconds: number) => {
      const v = veil.current;
      if (!v) return;
      v.style.transitionDuration = `${Math.max(0.01, seconds)}s`;
      v.dataset.on = on ? "1" : "0";
    };
    let pushTimer = 0;
    const setSky = (on: boolean, seconds: number) => {
      const el = heroSky.current;
      if (!el) return;
      el.style.transitionDuration = `${Math.max(0.01, seconds)}s`;
      el.dataset.on = on ? "1" : "0";
    };
    const offs = [
      core.events.on("ready", () => later(() => setReady(true))),
      core.events.on("outside", (e) => {
        if ("kind" in e) return; // a city event seen through the window, not the flight
        const { phase, seconds } = e;
        if (phase === "start") {
          router.prefetch("/home");
          if (host) host.dataset.outside = "1";
          setVeil(true, core.reducedMotion ? OUTSIDE.fadeSeconds : OUTSIDE.moveSeconds);
          later(() => {
            setHandoff(true);
            setHeroLayer(true);
          });
        } else if (phase === "cover") {
          // The last part of the move: the hero photo itself fades in over the dome (same cover
          // fit and crop as /home's hero, under the same gradient), so the frame /home takes over
          // from is the hero by construction. /home goes in once that layer is fully opaque.
          later(() => {
            const el = heroSky.current;
            const go = () => {
              setSky(true, SKY_FADE);
              window.clearTimeout(pushTimer);
              pushTimer = window.setTimeout(
                () => {
                  markArrivalFromRoom();
                  router.push("/home");
                },
                SKY_FADE * 1000 + 60,
              );
            };
            if (el && !el.complete) {
              // not here yet (slow connection): wait for it, but not for long
              let fired = false;
              const once = () => {
                if (!fired) {
                  fired = true;
                  go();
                }
              };
              el.addEventListener("load", once, { once: true });
              el.addEventListener("error", once, { once: true });
              window.setTimeout(once, 1500);
            } else go();
          });
        } else if (phase === "arrived") {
          // /home is already in (it appears at once over the identical hero layer): let it paint
          // before the room's host goes
          window.setTimeout(() => setHandoff(false), 400);
        } else if (phase === "return") {
          setVeil(false, seconds);
          setSky(false, seconds);
        } else if (phase === "inside") {
          if (host) delete host.dataset.outside;
          setVeil(false, 0.2);
          setSky(false, 0.2);
          window.clearTimeout(pushTimer);
          later(() => setHandoff(false));
        }
      }),
      core.events.on("error", (e) => later(() => setFailure(e.message))),
      core.events.on("contextlost", () => later(() => setFailure("context lost"))),
      core.events.on("contextrestored", () => later(() => setFailure(null))),
    ];
    return () => {
      window.clearTimeout(pushTimer);
      offs.forEach((off) => off());
      if (window.__room === core) delete window.__room;
    };
  }, [core, router]);

  // the hand-off layer's image loads in idle time once the visitor is in (never before the room)
  useEffect(() => {
    if (!entered) return;
    const run = () => setHeroLayer(true);
    if (typeof window.requestIdleCallback === "function") {
      const id = window.requestIdleCallback(run, { timeout: 6000 });
      return () => window.cancelIdleCallback(id);
    }
    const t = window.setTimeout(run, 3000);
    return () => window.clearTimeout(t);
  }, [entered]);

  // the entrance hands the room over (Intro.tsx); the sound comes in on the first real gesture there
  const onEnter = useCallback(() => {
    core?.entered();
    setEntered(true);
    // keyboard focus moves into the room, unless the visitor has already put it somewhere
    if (!document.activeElement || document.activeElement === document.body)
      hostRef.current?.focus({ preventScroll: true });
  }, [core]);

  return (
    <div
      ref={hostRef}
      className="room-host"
      data-active={active ? "1" : "0"}
      data-handoff={handoff ? "1" : "0"}
      data-loading={entered ? undefined : "1"}
      tabIndex={-1}
      role="region"
      aria-label="The room"
      aria-hidden={active ? undefined : true}
      inert={!active}
    >
      <Canvas
        className="room-canvas"
        aria-hidden="true"
        frameloop={live ? "demand" : "never"}
        dpr={core ? core.pixelRatio : 1}
        flat
        gl={{ antialias: false, alpha: false, stencil: false, depth: true, powerPreference: "high-performance" }}
        camera={{ fov: 50, near: 0.03, far: 60, position: [3.55, 1.58, -3.42] }}
        events={noEvents}
      >
        <RoomScene onCore={onCore} live={live} hostRef={hostRef} />
      </Canvas>
      {heroLayer && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={heroSky}
          className="handoff-sky"
          src="/images/hero-bg.jpg"
          alt=""
          aria-hidden="true"
          decoding="async"
          draggable={false}
        />
      )}
      <div ref={veil} className="handoff-veil" aria-hidden="true" />
      {core && (
        <Chrome
          core={core}
          hostRef={hostRef}
          entered={entered && !tourBusy && !tourTaken}
          ready={ready}
          onTour={startTour}
        />
      )}
      {core && <Sheet core={core} hostRef={hostRef} />}
      {core && ready && (
        <Tour core={core} hostRef={hostRef} entered={entered} startRef={tourStart} onBusy={onTourBusy} />
      )}
      <Intro core={core} onEnter={onEnter} />
      {failure && (
        <div className="room-error" role="alert">
          <div>
            <p>
              {failure === "context lost"
                ? "The room stopped drawing (the graphics context was lost). It may come back in a moment."
                : "The room could not be drawn on this device."}
            </p>
            <Link href="/home">Go to the portfolio</Link>
          </div>
        </div>
      )}
    </div>
  );
}
