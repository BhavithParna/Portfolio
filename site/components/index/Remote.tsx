"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { DESK, PHONE } from "./remote-geo";
import { RemoteView } from "./remote-view";

/* The remote. The picture is one canvas; each key is a real button lying exactly over its rendered key. */

const NAMES: Record<string, string> = { guide: "All channels", up: "Next channel", down: "Previous channel" };
const PLAIN: Record<string, string> = { guide: "All", up: "\u2303", down: "\u2304", play: "\u25b6" };

type Props = {
  phone: boolean;
  style?: CSSProperties;
  hidden: boolean;
  /** what the play key does now; without it the key is unlit */
  play: string | null;
  press: (key: string) => void;
  /** hands the drawn remote to the page, so the light of the set can reach it */
  onView: (v: RemoteView | null) => void;
};

export function Remote({ phone, style, hidden, play, press, onView }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<RemoteView | null>(null);
  const [shown, setShown] = useState<"" | " is-in" | " is-in is-plain">("");
  const geo = phone ? PHONE : DESK;

  useEffect(() => {
    let v: RemoteView | null = null;
    try {
      v = new RemoteView(canvas.current!, phone ? "phone" : "desk", geo, () => setShown(" is-in"));
    } catch {
      queueMicrotask(() => setShown(" is-in is-plain"));
    }
    view.current = v;
    onView(v);
    return () => {
      v?.destroy();
      view.current = null;
      onView(null);
    };
  }, [phone, geo, onView]);

  useEffect(() => {
    view.current?.live("play", !!play);
  }, [play, phone]);

  return (
    <div
      className={`tv-remote${phone ? " is-docked" : ""}${shown}${hidden ? " is-down" : ""}`}
      style={style}
      inert={hidden}
      role="group"
      aria-label="Remote control"
    >
      <canvas ref={canvas} aria-hidden />
      {geo.keys.map(([name, x, y, w, h, a]) => (
        <button
          key={name}
          type="button"
          className="tv-key"
          aria-label={name === "play" ? (play ?? "Play") : (NAMES[name] ?? name)}
          disabled={name === "play" && !play}
          style={{
            left: `${x * 100}%`,
            top: `${y * 100}%`,
            width: `${w * 100}%`,
            height: `${h * 100}%`,
            transform: `translate(-50%,-50%) rotate(${a}deg)`,
          }}
          onPointerEnter={(e) => {
            if (e.pointerType === "mouse") view.current?.hover(name, true);
          }}
          onPointerLeave={() => {
            view.current?.hover(name, false);
            view.current?.hold(name, false);
          }}
          onPointerDown={() => view.current?.hold(name, true)}
          onPointerUp={() => view.current?.hold(name, false)}
          onPointerCancel={() => view.current?.hold(name, false)}
          onClick={() => {
            view.current?.fire(name);
            press(name);
          }}
        >
          <span aria-hidden>{PLAIN[name] ?? name}</span>
        </button>
      ))}
    </div>
  );
}
