"use client";

import { useCallback, useEffect, useRef, useState, type MutableRefObject, type RefObject } from "react";
import type { RoomCore } from "@/lib/room/engine/core";
import { TOUR, TOUR_HANDOFF, rememberTour, tourOffered } from "@/lib/room/tour";
import "./intro-tour.css";

/*
  The guided tour. Once per browser session (per tab) it starts by itself the moment the entrance
  hands the room over; finishing or skipping it (Skip on every card, or Escape) is kept in
  sessionStorage (lib/room/tour.ts), so a reload or a return from /home in the same tab does not
  tour again, while a new tab or visit does. The foot's "Tour" button starts it any time.

  Each stop is a note in the room (engine/tour-note.ts): a small paper card set down beside the
  object, pinned to the wall or standing on the desk, with the stop's title and one sentence,
  pencil dots for the progress and hand-drawn "back" / "next" marks in its corners. The camera
  flies to a view that shows the card and the object together (the ordinary flight, nothing
  opened); the card comes up when it lands. The marks on the card are clicked like buttons; the
  arrow keys step and Escape leaves; a quiet "skip tour" stays at the foot of the screen. Clicking
  an object in the scene also ends the tour (the visitor has taken over). The last step flies home
  and leaves one line on how to move. For assistive technology the card's words and its two marks
  are also in the DOM, visually hidden.
*/

type Phase = "off" | "on";

function storage(): Storage | null {
  try {
    return window.sessionStorage;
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
  /** The tour is up or about to start (the chrome holds its own first-visit hint meanwhile). */
  onBusy: (busy: boolean, took: boolean) => void;
}) {
  const [phase, setPhase] = useState<Phase>("off");
  const [index, setIndex] = useState(0);
  const [arrived, setArrived] = useState(false);
  const [handoff, setHandoff] = useState(false);
  // not toured yet in this tab: the tour is coming (the chrome holds its own hint from the start)
  const [willOffer, setWillOffer] = useState(() => tourOffered(storage()));
  const nextBtn = useRef<HTMLButtonElement>(null);
  const flightId = useRef(0);

  const stop = TOUR[index]!;

  useEffect(() => {
    onBusy(willOffer || phase !== "off", phase === "on");
  }, [phase, willOffer, onBusy]);

  const go = useCallback(
    (i: number) => {
      const id = ++flightId.current;
      const s = TOUR[i]!;
      setIndex(i);
      setArrived(false);
      const note = core.tourNote;
      const frame = note?.place(s, { title: s.title, text: s.text, index: i, count: TOUR.length }) ?? null;
      const flight = frame ? core.show(`tour:${i}`, undefined, { frame, propId: s.anchor }) : core.show(s.frame);
      void flight.then(() => {
        if (flightId.current !== id) return;
        note?.reveal();
        setArrived(true);
      });
    },
    [core],
  );

  const start = useCallback(() => {
    setWillOffer(false);
    setHandoff(false);
    setPhase("on");
    go(0);
  }, [go]);

  const end = useCallback(
    (flyHome: boolean) => {
      // finished, skipped or taken over: either way, not again in this session
      rememberTour(storage(), "taken");
      flightId.current++;
      core.tourNote?.hide();
      setPhase("off");
      setArrived(false);
      if (flyHome) {
        void core.show("home");
        setHandoff(true);
      }
    },
    [core],
  );

  // not toured yet this session: straight into stop 1 as soon as the room is handed over (a beat for the fade)
  useEffect(() => {
    if (!entered || !willOffer) return;
    const t = window.setTimeout(start, 350);
    return () => window.clearTimeout(t);
  }, [entered, willOffer, start]);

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

  // keyboard focus onto the (visually hidden) next mark when the card comes up
  useEffect(() => {
    if (phase === "on" && arrived) nextBtn.current?.focus({ preventScroll: true });
  }, [phase, arrived, index]);

  // the marks on the card, clicked: caught before the room's own drag and pick
  useEffect(() => {
    const host = hostRef.current;
    if (phase === "off" || !host) return;
    let pressed: string | null = null;
    const at = (e: PointerEvent | MouseEvent) => {
      const r = host.getBoundingClientRect();
      return core.tourNote?.hit(e.clientX - r.left, e.clientY - r.top) ?? null;
    };
    const onDown = (e: PointerEvent) => {
      const h = at(e);
      pressed = h;
      if (h) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    const onUp = (e: PointerEvent) => {
      const h = at(e);
      const was = pressed;
      pressed = null;
      if (!h && !was) return;
      e.stopPropagation();
      if (h !== was) return;
      if (h === "next") {
        if (index + 1 < TOUR.length) go(index + 1);
        else end(true);
      } else if (h === "back" && index > 0) go(index - 1);
    };
    const swallow = (e: MouseEvent) => {
      if (at(e)) e.stopPropagation();
    };
    const onMove = (e: PointerEvent) => {
      const h = at(e);
      host.style.cursor = h === "next" || h === "back" ? "pointer" : "";
    };
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("pointerup", onUp, true);
    window.addEventListener("click", swallow, true);
    window.addEventListener("pointermove", onMove, true);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("pointerup", onUp, true);
      window.removeEventListener("click", swallow, true);
      window.removeEventListener("pointermove", onMove, true);
      host.style.cursor = "";
    };
  }, [core, hostRef, phase, index, go, end]);

  // keys: arrows step, Escape leaves; caught before the walk (arrows) and the engine (Escape)
  useEffect(() => {
    if (phase === "off") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (hostRef.current?.dataset.sheet) return;
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        end(true);
      } else if ((e.key === "ArrowRight" || e.key === "ArrowLeft")) {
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
  }, [phase, index, go, end, hostRef]);

  // the visitor takes over: a click on an object, the window, the TV
  useEffect(() => {
    if (phase === "off") return;
    const offs = [
      core.events.on("select", () => window.setTimeout(() => end(false), 0)),
      core.events.on("outside", (e) => {
        if ("phase" in e && e.phase === "start") window.setTimeout(() => end(false), 0);
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [core, phase, end]);

  const last = index === TOUR.length - 1;
  return (
    <>
      {phase === "on" && (
        <>
          <div className="tour-sr" role="group" aria-label={`Tour, stop ${index + 1} of ${TOUR.length}`}>
            <div aria-live="polite">
              <h2>{stop.title}</h2>
              <p>{stop.text}</p>
            </div>
            <button type="button" onClick={() => go(index - 1)} disabled={index === 0}>
              Back
            </button>
            <button ref={nextBtn} type="button" onClick={() => (last ? end(true) : go(index + 1))}>
              {last ? "Done" : "Next"}
            </button>
          </div>
          <button type="button" className="tour-skip-link" onClick={() => end(true)}>
            skip tour
          </button>
        </>
      )}
      <p className="tour-handoff" data-on={handoff ? "1" : "0"} aria-live="polite">
        {handoff ? TOUR_HANDOFF : ""}
      </p>
    </>
  );
}
