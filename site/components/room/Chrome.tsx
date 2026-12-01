"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { projects } from "@/lib/projects";
import type { RoomCore } from "@/lib/room/engine/core";
import { QUALITY_TIERS, type QualityTier } from "@/lib/room/engine/quality";
import { manifest, type Zone } from "@/lib/room/manifest";
import { OWNER, SKY_CREDIT } from "@/lib/room/site";

/*
  Top bar, the object label, the keyboard focus mark, the quiet foot controls, the first-visit
  hint and the room's DOM equivalent (a visually hidden list of the objects, in Tab order).
  Port of the Vite build's ui/chrome.ts and engine/keyboard.ts.

  The label and the mark follow the pointer and the camera: they are moved through refs from the
  engine's per-frame callback and from its hover events, never through React state.
*/

const NAV: ReadonlyArray<[Zone, string]> = [
  ["home", "Home"],
  ["about", "About"],
  ["library", "Library"],
  ["workshop", "Workshop"],
  ["contact", "Contact"],
];

const LABEL_DX = 18;
const LABEL_DY = 20;
const MARK_PAD = 7;
const HINT_SECONDS = 26;

function captionSub(propId: string): Array<string | { b: string }> {
  const entry = manifest[propId];
  if (!entry) return [];
  const project = entry.projectSlug ? projects.find((p) => p.slug === entry.projectSlug) : undefined;
  if (project && project.title === entry.label) return [project.context, " ", { b: "· open" }];
  if (project) return [project.title, " ", { b: "· open" }];
  if (entry.hint && entry.kind !== "toy") return [{ b: entry.hint }];
  if (entry.kind === "toy") return [{ b: entry.hint ?? "Try it" }];
  if (entry.kind === "contact") return ["Contact ", { b: "· open" }];
  if (entry.kind !== "none") {
    const title = entry.note?.title ?? "About";
    if (title.toLowerCase() === entry.label.toLowerCase()) return [{ b: "Open" }];
    return [title, " ", { b: "· open" }];
  }
  return [];
}

export default function Chrome({
  core,
  hostRef,
  entered,
  ready,
}: {
  core: RoomCore;
  hostRef: RefObject<HTMLDivElement | null>;
  entered: boolean;
  ready: boolean;
}) {
  const caption = useRef<HTMLDivElement>(null);
  const capName = useRef<HTMLDivElement>(null);
  const capSub = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLDivElement>(null);
  const hint = useRef<HTMLDivElement>(null);
  const hintLook = useRef<HTMLSpanElement>(null);
  const hintOpen = useRef<HTMLSpanElement>(null);
  const navLinks = useRef(new Map<Zone, HTMLButtonElement>());
  const keysNav = useRef<HTMLElement>(null);
  const [tier, setTier] = useState<QualityTier>(() => core.quality().tier);
  const [sound, setSound] = useState(() => core.audio.state.enabled);
  const order = useMemo(() => (ready ? core.focusOrder() : []), [core, ready]);

  useEffect(() => core.audio.onChange((s) => setSound(s.enabled)), [core]);

  // hover label, focus mark, zone marker, hint: imperative, from the engine's events and frames
  useEffect(() => {
    const host = hostRef.current;
    const cap = caption.current;
    const nameEl = capName.current;
    const subEl = capSub.current;
    const markEl = mark.current;
    if (!host || !cap || !nameEl || !subEl || !markEl) return;
    const pointer = { x: 0, y: 0, known: false };
    let hovered: string | null = null;
    let focused: string | null = null;
    let mode: "pointer" | "keys" = "pointer";
    let capW = 0;
    let capH = 0;

    // the item that matches where the visitor is; none while free-walking
    let lit = "";
    const setZone = (zone: string) => {
      lit = zone;
      for (const [z, b] of navLinks.current) b.setAttribute("aria-current", String(z === zone));
    };
    setZone("home");

    const placeLabel = () => {
      if (cap.dataset.on !== "1") return;
      const W = host.clientWidth;
      const H = host.clientHeight;
      let x: number;
      let y: number;
      const box = mode === "keys" && hovered ? core.screenBox(hovered) : null;
      if (box) {
        x = box.x1 + MARK_PAD + 14;
        if (x + capW > W - 16) x = box.x0 - MARK_PAD - 14 - capW;
        y = box.y0 - MARK_PAD;
      } else if (pointer.known) {
        x = pointer.x + LABEL_DX;
        if (x + capW > W - 16) x = pointer.x - LABEL_DX - capW;
        y = pointer.y + LABEL_DY;
        if (y + capH > H - 60) y = pointer.y - LABEL_DY - capH;
      } else {
        x = 28;
        y = H - capH - 28;
      }
      x = Math.max(16, Math.min(W - capW - 16, x));
      y = Math.max(76, Math.min(H - capH - 16, y));
      cap.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
    };

    const placeMark = () => {
      const box = focused && !host.dataset.sheet ? core.screenBox(focused) : null;
      if (!box) {
        markEl.dataset.on = "0";
        return;
      }
      const W = host.clientWidth;
      const H = host.clientHeight;
      const x0 = Math.max(8, box.x0 - MARK_PAD);
      const y0 = Math.max(8, box.y0 - MARK_PAD);
      const x1 = Math.min(W - 8, box.x1 + MARK_PAD);
      const y1 = Math.min(H - 8, box.y1 + MARK_PAD);
      if (x1 - x0 < 12 || y1 - y0 < 12) {
        markEl.dataset.on = "0";
        return;
      }
      markEl.dataset.on = "1";
      markEl.style.transform = `translate3d(${Math.round(x0)}px, ${Math.round(y0)}px, 0)`;
      markEl.style.width = `${Math.round(x1 - x0)}px`;
      markEl.style.height = `${Math.round(y1 - y0)}px`;
    };

    const showCaption = (propId: string | null) => {
      hovered = propId;
      const entry = propId ? manifest[propId] : undefined;
      if (!entry || !propId || host.dataset.sheet) {
        cap.dataset.on = "0";
        return;
      }
      nameEl.textContent = entry.label;
      subEl.replaceChildren(
        ...captionSub(propId).map((part) => {
          if (typeof part === "string") return part;
          const b = document.createElement("b");
          b.textContent = part.b;
          return b;
        }),
      );
      capW = cap.offsetWidth;
      capH = cap.offsetHeight;
      cap.dataset.on = "1";
      placeLabel();
    };

    const onPointerMove = (e: PointerEvent) => {
      const rect = host.getBoundingClientRect();
      pointer.x = e.clientX - rect.left;
      pointer.y = e.clientY - rect.top;
      pointer.known = true;
      mode = "pointer";
      placeLabel();
    };
    host.addEventListener("pointermove", onPointerMove);

    // the hint: each half fades once done; the line leaves when both are, or after HINT_SECONDS
    const hintEl = hint.current;
    const look = hintLook.current;
    const open = hintOpen.current;
    let hintOver = false;
    let hintTimer = 0;
    const hideHint = () => {
      hintOver = true;
      if (hintEl) hintEl.dataset.on = "0";
      window.clearTimeout(hintTimer);
    };
    const learned = (part: HTMLElement | null) => {
      if (!part || part.dataset.done) return;
      part.dataset.done = "1";
      if (look?.dataset.done && open?.dataset.done) hideHint();
      else if (hintEl) hintEl.dataset.half = "1";
    };
    const keyboardHint = () => {
      if (hintOver || !hintEl || hintEl.dataset.keys) return;
      hintEl.dataset.keys = "1";
      if (look) look.textContent = "Enter opens";
      if (open) open.textContent = "Esc steps back";
    };
    const armHint = () => {
      window.clearTimeout(hintTimer);
      hintTimer = window.setTimeout(() => {
        core.attract();
        hintTimer = window.setTimeout(() => {
          if (hintOver || !hintEl) return;
          hintEl.dataset.on = "1";
          hintTimer = window.setTimeout(hideHint, HINT_SECONDS * 1000);
        }, 1000);
      }, 1200);
    };
    (host as HTMLElement & { armHint?: () => void }).armHint = armHint;

    const offFrame = core.onFrame(() => {
      // events say where the camera is heading; once it rests, the camera has the last word (a walk
      // away from home or from a zone raises no event of its own)
      const at = core.resting();
      if (at === "walk") {
        if (lit !== "") setZone("");
      } else if (at && at !== lit && NAV.some(([z]) => z === at)) setZone(at);
      if (focused) placeMark();
      if (mode === "keys" && hovered) placeLabel();
    });
    const offs = [
      core.events.on("hover", showCaption),
      core.events.on("focus", (propId) => {
        focused = propId;
        if (propId) {
          mode = "keys";
          keyboardHint();
        }
        placeMark();
        placeLabel();
      }),
      core.events.on("select", (propId) => {
        cap.dataset.on = "0";
        if (hintEl?.dataset.keys) learned(look);
        if (manifest[propId] && manifest[propId]!.kind !== "toy") learned(open);
      }),
      core.events.on("drag", () => learned(look)),
      core.events.on("frame", ({ propId }) => {
        const z = propId ? manifest[propId]?.zone : undefined;
        if (z) setZone(z);
      }),
      core.events.on("zone", ({ zone }) => setZone(zone)),
      core.events.on("close", () => {
        if (hintEl?.dataset.keys) learned(open);
        placeMark();
      }),
      core.events.on("home", () => setZone("home")),
      core.events.on("quality", ({ tier: t }) => window.setTimeout(() => setTier(t), 0)),
    ];
    return () => {
      offs.forEach((off) => off());
      offFrame();
      host.removeEventListener("pointermove", onPointerMove);
      window.clearTimeout(hintTimer);
      delete (host as HTMLElement & { armHint?: () => void }).armHint;
    };
  }, [core, hostRef]);

  useEffect(() => {
    if (!entered) return;
    (hostRef.current as (HTMLElement & { armHint?: () => void }) | null)?.armHint?.();
  }, [entered, hostRef]);

  return (
    <>
      <header className="bar">
        <button type="button" className="bar-name echo" aria-label={OWNER} onClick={() => void core.home()}>
          <span className="echo-back" aria-hidden="true">
            {OWNER}
          </span>
          <span>{OWNER}</span>
        </button>
        <nav className="bar-nav" aria-label="Places in the room">
          {NAV.map(([zone, label]) => (
            <button
              key={zone}
              type="button"
              className="bar-link"
              ref={(el) => {
                if (el) navLinks.current.set(zone, el);
                else navLinks.current.delete(zone);
              }}
              onClick={() => void core.flyToZone(zone)}
            >
              {label}
            </button>
          ))}
        </nav>
      </header>

      {/* the room's DOM equivalent: Tab walks the objects, Enter opens one */}
      <nav
        ref={keysNav}
        className="room-keys"
        aria-label="Objects in the room"
        onBlur={(e) => {
          if (!(e.relatedTarget instanceof Node) || !keysNav.current?.contains(e.relatedTarget)) core.keyFocus(null);
        }}
      >
        <ul>
          {order.map((id) => {
            const entry = manifest[id];
            if (!entry || entry.kind === "none") return null;
            return (
              <li key={id}>
                <button
                  type="button"
                  data-prop={id}
                  onFocus={() => core.keyFocus(id)}
                  onClick={(e) => {
                    e.preventDefault();
                    core.keySelect(id, e.nativeEvent);
                  }}
                >
                  {entry.label}
                </button>
              </li>
            );
          })}
        </ul>
      </nav>

      <div ref={caption} className="caption" aria-hidden="true">
        <div ref={capName} className="caption-name" />
        <div ref={capSub} className="caption-sub" />
      </div>
      <div ref={mark} className="focus-mark" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </div>

      <div className="foot">
        <button type="button" className="sound-switch" aria-label="Sound" aria-pressed={sound} onClick={() => core.audio.setEnabled(!core.audio.state.enabled)}>
          {`Sound: ${sound ? "on" : "off"}`}
        </button>
        <i />
        <button
          type="button"
          onClick={() => {
            const i = QUALITY_TIERS.indexOf(core.quality().tier);
            const next = QUALITY_TIERS[(i + 1) % QUALITY_TIERS.length]!;
            core.setQuality(next);
            setTier(next);
          }}
        >
          {`Detail: ${tier}`}
        </button>
        <i />
        <a href={SKY_CREDIT.href} target="_blank" rel="noopener">{`Sky: ${SKY_CREDIT.author}, ${SKY_CREDIT.source}`}</a>
      </div>

      <div ref={hint} className="hint" aria-hidden="true">
        <span ref={hintLook}>Drag to look, WASD to walk</span>
        <i>·</i>
        <span ref={hintOpen}>everything here opens</span>
      </div>
    </>
  );
}
