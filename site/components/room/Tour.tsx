"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject, type RefObject } from "react";
import type { RoomCore } from "@/lib/room/engine/core";
import { TOUR, TOUR_HANDOFF, rememberTour, tourOffered } from "@/lib/room/tour";
import "./intro-tour.css";

/*
  The guided tour. On a first visit, once the entrance has handed the room over, a small card
  pinned beside the desk lamp offers it ("Take the tour" / "Explore on my own"); the answer is
  kept in localStorage (lib/room/tour.ts). The foot's "Tour" button starts it again any time.

  At each stop the camera flies to the object's own frame (cameras.json, through core.show: the
  ordinary flight, nothing opened) and a caption appears pinned beside the object on screen, with
  corner marks round it: a title and one sentence, Back / Next, a dot per stop. Arrow keys step,
  Escape leaves. Clicking an object in the scene also ends the tour (the visitor has taken over).
  The last step flies home and leaves one line on how to move.

  The card and the marks are moved from the engine's per-frame callback through refs, as the
  hover label is (Chrome.tsx).
*/

type Phase = "off" | "offer" | "on";

const PAD = 10;
const GAP = 22;
const EDGE = 16;
const TOP = 84;
const BOTTOM = 64;

function storage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export default function Tour({
  core,
  hostRef,
  entered,
  startRef,
  onBusy,
}: {
  core: RoomCore;
  hostRef: RefObject<HTMLDivElement | null>;
  /** The entrance has handed the room over. */
  entered: boolean;
  /** Filled with "start the tour" once the room is handed over (the foot's Tour button calls it). */
  startRef: MutableRefObject<(() => void) | null>;
  /** The offer or the tour is up (the chrome holds its own first-visit hint meanwhile). */
  onBusy: (busy: boolean, took: boolean) => void;
}) {
  const [phase, setPhase] = useState<Phase>("off");
  const [index, setIndex] = useState(0);
  const [arrived, setArrived] = useState(false);
  const [handoff, setHandoff] = useState(false);
  // a first visit: the offer is coming (the chrome holds its own hint from the start, not 0.9 s late)
  const [willOffer, setWillOffer] = useState(() => tourOffered(storage()));
  const card = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const nextBtn = useRef<HTMLButtonElement>(null);
  const offerBtn = useRef<HTMLButtonElement>(null);
  const flightId = useRef(0);

  const stop = TOUR[index]!;
  const anchor = phase === "offer" ? "lamp" : phase === "on" ? stop.anchor : null;
  const shown = phase === "offer" || (phase === "on" && arrived);

  // first visit: the offer, a moment after the room is handed over
  useEffect(() => {
    if (!entered || !willOffer) return;
    const t = window.setTimeout(() => setPhase((p) => (p === "off" ? "offer" : p)), 900);
    return () => window.clearTimeout(t);
  }, [entered, willOffer]);

  useEffect(() => {
    onBusy(willOffer || phase !== "off", phase === "on");
  }, [phase, willOffer, onBusy]);

  const go = useCallback(
    (i: number) => {
      const id = ++flightId.current;
      setIndex(i);
      setArrived(false);
      void core.show(TOUR[i]!.frame).then(() => {
        if (flightId.current === id) setArrived(true);
      });
    },
    [core],
  );

  const start = useCallback(() => {
    rememberTour(storage(), "taken");
    setWillOffer(false);
    setHandoff(false);
    setPhase("on");
    go(0);
  }, [go]);

  const end = useCallback(
    (flyHome: boolean) => {
      flightId.current++;
      setPhase("off");
      setArrived(false);
      if (flyHome) {
        void core.show("home");
        setHandoff(true);
      }
    },
    [core],
  );

  const decline = useCallback(() => {
    rememberTour(storage(), "declined");
    setWillOffer(false);
    setPhase("off");
  }, []);

  // the foot's button
  useEffect(() => {
    startRef.current = entered ? start : null;
    return () => {
      startRef.current = null;
    };
  }, [entered, start, startRef]);

  // the hand-off line goes by itself
  useEffect(() => {
    if (!handoff) return;
    const t = window.setTimeout(() => setHandoff(false), 6000);
    return () => window.clearTimeout(t);
  }, [handoff]);

  // keyboard focus onto the card's main button when it appears
  useEffect(() => {
    if (phase === "offer") offerBtn.current?.focus({ preventScroll: true });
    else if (phase === "on" && arrived) nextBtn.current?.focus({ preventScroll: true });
  }, [phase, arrived, index]);

  // keys: arrows step, Escape leaves; caught before the walk (arrows) and the engine (Escape)
  useEffect(() => {
    if (phase === "off") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (hostRef.current?.dataset.sheet) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        if (phase === "offer") decline();
        else end(true);
      } else if (phase === "on" && (e.key === "ArrowRight" || e.key === "ArrowLeft")) {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        if (e.key === "ArrowRight") {
          if (index + 1 < TOUR.length) go(index + 1);
          else end(true);
        } else if (index > 0) go(index - 1);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (phase === "on" && (e.key === "ArrowRight" || e.key === "ArrowLeft")) e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKeyUp, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKeyUp, true);
    };
  }, [phase, index, go, end, decline, hostRef]);

  // the visitor takes over: a click on an object, the window, the TV
  useEffect(() => {
    if (phase === "off") return;
    const offs = [
      core.events.on("select", () => window.setTimeout(() => (phase === "offer" ? decline() : end(false)), 0)),
      core.events.on("outside", (e) => {
        if ("phase" in e && e.phase === "start") window.setTimeout(() => end(false), 0);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [core, phase, end, decline]);

  // pin the card and the marks beside the object, every frame
  useEffect(() => {
    const host = hostRef.current;
    const c = card.current;
    const m = mark.current;
    if (!host || !c || !m || !anchor) return;
    const place = () => {
      const W = host.clientWidth;
      const H = host.clientHeight;
      const cw = c.offsetWidth;
      const ch = c.offsetHeight;
      const b = core.screenBox(anchor);
      const box = b && b.x1 > 0 && b.x0 < W && b.y1 > 0 && b.y0 < H ? b : null;
      let x: number;
      let y: number;
      if (box) {
        const x0 = Math.max(EDGE, box.x0 - PAD);
        const y0 = Math.max(TOP - 10, box.y0 - PAD);
        const x1 = Math.min(W - EDGE, box.x1 + PAD);
        const y1 = Math.min(H - BOTTOM + 10, box.y1 + PAD);
        const big = x1 - x0 > W * 0.7 && y1 - y0 > H * 0.6;
        m.dataset.on = big ? "0" : "1";
        m.style.transform = `translate3d(${Math.round(x0)}px, ${Math.round(y0)}px, 0)`;
        m.style.width = `${Math.round(x1 - x0)}px`;
        m.style.height = `${Math.round(y1 - y0)}px`;
        const cy = (y0 + y1) / 2 - ch / 2;
        if (x1 + GAP + cw <= W - EDGE) {
          x = x1 + GAP;
          y = cy;
        } else if (x0 - GAP - cw >= EDGE) {
          x = x0 - GAP - cw;
          y = cy;
        } else {
          // no room at either side (a close-up): under the object if it fits, else low on the left
          x = (x0 + x1) / 2 - cw / 2;
          y = y1 + GAP + ch <= H - BOTTOM ? y1 + GAP : H - BOTTOM - ch;
        }
      } else {
        m.dataset.on = "0";
        x = 28;
        y = H - BOTTOM - ch;
      }
      x = Math.max(EDGE, Math.min(W - cw - EDGE, x));
      y = Math.max(TOP, Math.min(H - ch - BOTTOM, y));
      c.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    };
    place();
    const off = core.onFrame(place);
    window.addEventListener("resize", place);
    return () => {
      off();
      window.removeEventListener("resize", place);
    };
  }, [core, hostRef, anchor, index, phase, arrived]);

  const last = index === TOUR.length - 1;
  return (
    <>
      <div ref={mark} className="tour-mark" data-on="0" data-shown={phase === "on" && arrived ? "1" : "0"} aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>
      <div
        ref={card}
        className="tour-card"
        data-shown={shown ? "1" : "0"}
        data-kind={phase}
        role="group"
        aria-label={phase === "offer" ? "Tour of the room" : `Tour, stop ${index + 1} of ${TOUR.length}`}
        hidden={phase === "off"}
      >
        {phase === "offer" ? (
          <>
            <p className="tour-text">First time here? I can show you round. It takes about a minute.</p>
            <div className="tour-actions">
              <button ref={offerBtn} type="button" className="tour-primary" onClick={start}>
                Take the tour
              </button>
              <button type="button" onClick={decline}>
                Explore on my own
              </button>
            </div>
          </>
        ) : phase === "on" ? (
          <>
            <div aria-live="polite">
              <h2 className="tour-title">{stop.title}</h2>
              <p className="tour-text">{stop.text}</p>
            </div>
            <div className="tour-actions">
              <ol className="tour-dots" aria-label={`Stop ${index + 1} of ${TOUR.length}`}>
                {TOUR.map((s, i) => (
                  <li key={s.frame} data-on={i === index ? "1" : undefined} data-past={i < index ? "1" : undefined}>
                    <button type="button" aria-label={s.title} aria-current={i === index ? "step" : undefined} tabIndex={-1} onClick={() => go(i)} />
                  </li>
                ))}
              </ol>
              <span className="tour-steps">
                <button type="button" onClick={() => go(index - 1)} disabled={index === 0}>
                  Back
                </button>
                <button ref={nextBtn} type="button" className="tour-primary" onClick={() => (last ? end(true) : go(index + 1))}>
                  {last ? "Done" : "Next"}
                </button>
              </span>
            </div>
            <button type="button" className="tour-close" aria-label="Leave the tour" onClick={() => end(true)}>
              ×
            </button>
          </>
        ) : null}
      </div>
      <p className="tour-handoff" data-on={handoff ? "1" : "0"} aria-live="polite">
        {handoff ? TOUR_HANDOFF : ""}
      </p>
    </>
  );
}
