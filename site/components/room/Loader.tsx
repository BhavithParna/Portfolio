"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { RoomCore } from "@/lib/room/engine/core";
import { STILL_AVIF, STILL_JPG } from "@/lib/room/still";
import Echo from "./Echo";

/*
  Loader: the Blender still, the name, one hairline that fills. When the room is ready it waits
  for one click (or Enter / Space while nothing else has focus), then fades over the live room
  and hands keyboard focus to the room.
*/
export default function Loader({ core, onEnter }: { core: RoomCore | null; onEnter: () => void }) {
  const router = useRouter();
  const [state, setState] = useState<"loading" | "ready" | "leaving" | "gone">("loading");
  const [error, setError] = useState<string | null>(null);
  const [stillOk, setStillOk] = useState(true);
  const rule = useRef<HTMLDivElement>(null);
  const status = useRef<HTMLSpanElement>(null);
  const enter = useRef<HTMLButtonElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!core) return;
    const offs = [
      core.events.on("progress", (p) => {
        rule.current?.style.setProperty("--p", String(Math.min(1, p.overall)));
        if (status.current) status.current.textContent = `Lighting the room  ${String(Math.round(p.overall * 100)).padStart(2, "0")}`;
      }),
      // one discrete event each; deferred so no React update runs inside the frame callback
      core.events.on("ready", () => window.setTimeout(() => setState((s) => (s === "loading" ? "ready" : s)), 0)),
      core.events.on("error", (e) => window.setTimeout(() => setError(e.message), 0)),
    ];
    return () => offs.forEach((off) => off());
  }, [core]);

  useEffect(() => {
    if (state !== "ready") return;
    rule.current?.style.setProperty("--p", "1");
    enter.current?.focus({ preventScroll: true });
  }, [state]);

  useEffect(() => {
    if (state !== "leaving") return;
    const t = window.setTimeout(() => setState("gone"), 1200);
    return () => window.clearTimeout(t);
  }, [state]);

  const leave = () => {
    if (state !== "ready") return;
    setState("leaving");
    onEnter();
  };

  useEffect(() => {
    if (state !== "ready") return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      // only when the key is for the loader: not a press on another control
      const t = e.target;
      const ours = t === document.body || t === document.documentElement || (t instanceof Node && !!root.current?.contains(t));
      if (!ours || (t instanceof Element && t !== enter.current && t.closest("button, a[href], input, textarea, select"))) return;
      e.preventDefault();
      leave();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (state === "gone") return null;
  return (
    <div ref={root} className="loader" data-state={state} onClick={leave}>
      {stillOk && (
        <picture>
          <source srcSet={STILL_AVIF} type="image/avif" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="loader-still" src={STILL_JPG} alt="" decoding="async" onError={() => setStillOk(false)} />
        </picture>
      )}
      <div className="loader-body">
        <Echo as="h1" className="loader-name" text="Bhavith Parna" />
        <div className="loader-rule" ref={rule}>
          <i />
        </div>
        <div className="loader-line">
          <span>
            <span role="status" aria-live="polite" hidden={state !== "loading" && !error}>
              {error ? <span>{`The room could not load (${error})`}</span> : <span ref={status}>Lighting the room</span>}
            </span>
            <button ref={enter} type="button" className="loader-enter" hidden={state === "loading" || !!error} onClick={leave}>
              Come in
            </button>
          </span>
          <button
            type="button"
            className="loader-pages"
            onClick={(e) => {
              e.stopPropagation();
              router.push("/home");
            }}
          >
            Read the pages instead
          </button>
        </div>
      </div>
    </div>
  );
}
