"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import type { RoomCore } from "@/lib/room/engine/core";
import type { ReadFace, ReadState, Reading } from "@/lib/room/engine/reading";
import type { Block, ReadDoc } from "@/lib/room/reading/content";
import { INK, fontFamily, type Page, type Run } from "@/lib/room/reading/layout";
import "./reader.css";

/*
  Reading in the room (the overlay half of engine/reading.ts). Nothing opens over the room: a book
  opens with the project on its pages, the CV is on the clipboard, a screen shows its own words,
  anything else has a small note beside it in the room, or a single line by it. While a page moves it is a texture; at rest this
  component lays the same lines (one layout, reading/layout.ts) over it as real DOM text, mapped
  onto the page's projected corners with a matrix3d. So the type is as sharp as the screen, and
  the links in it are real links.

  Also here: page turns (click a page's outer edge, the arrow keys, a swipe), the whole text for
  assistive technology (visually hidden), and on a narrow screen, where type set on the object
  would be too small, a plain sheet along the bottom with the same text.
*/

const KEY_NEXT = new Set(["ArrowRight", "PageDown"]);
const KEY_PREV = new Set(["ArrowLeft", "PageUp"]);

/** matrix3d that takes a w x h box onto the quad tl, tr, br, bl (screen pixels). */
function quadMatrix(w: number, h: number, q: [number, number][]): string | null {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q as [
    [number, number],
    [number, number],
    [number, number],
    [number, number],
  ];
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const dx3 = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const dy3 = y0 - y1 + y2 - y3;
  let a: number, b: number, d: number, e: number, g: number, hh: number;
  if (Math.abs(dx3) < 1e-9 && Math.abs(dy3) < 1e-9) {
    a = x1 - x0;
    b = x2 - x1;
    d = y1 - y0;
    e = y2 - y1;
    g = 0;
    hh = 0;
  } else {
    const det = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(det) < 1e-9) return null;
    g = (dx3 * dy2 - dx2 * dy3) / det;
    hh = (dx1 * dy3 - dx3 * dy1) / det;
    a = x1 - x0 + g * x1;
    b = x3 - x0 + hh * x3;
    d = y1 - y0 + g * y1;
    e = y3 - y0 + hh * y3;
  }
  a /= w;
  d /= w;
  g /= w;
  b /= h;
  e /= h;
  hh /= h;
  const v = [a, d, 0, g, b, e, 0, hh, 0, 0, 1, 0, x0, y0, 0, 1];
  if (!v.every(Number.isFinite)) return null;
  return `matrix3d(${v.map((n) => +n.toFixed(8)).join(",")})`;
}

const u = (n: number) => `calc(${+n.toFixed(2)} * var(--u))`;

function RunText({ r }: { r: Run }) {
  const style: CSSProperties = {
    left: u(r.x),
    top: u(r.top),
    height: u(r.lh),
    lineHeight: u(r.lh),
    fontSize: u(r.size),
    fontFamily: fontFamily(r.font),
    fontStyle: r.font === "serifItalic" ? "italic" : undefined,
    fontWeight: r.font === "serifMedium" || r.font === "sans" ? 500 : 400,
    color: `var(--ink-${r.ink})`,
  };
  if (!r.href) {
    return (
      <span className="reader-run" style={style} aria-hidden="true">
        {r.text}
      </span>
    );
  }
  const cls = "reader-run reader-link";
  return r.href.startsWith("/") ? (
    <Link className={cls} style={style} href={r.href}>
      {r.text}
    </Link>
  ) : (
    <a
      className={cls}
      style={style}
      href={r.href}
      {...(r.href.startsWith("mailto:") ? {} : { target: "_blank", rel: "noopener" })}
    >
      {r.text}
    </a>
  );
}

function PageInk({ page, ox }: { page: Page; ox: number }) {
  return (
    <>
      {page.boxes.map((b, i) =>
        b.kind === "image" && b.src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={i}
            className="reader-img"
            src={b.src}
            alt=""
            aria-hidden="true"
            draggable={false}
            style={{ left: u(b.x + ox), top: u(b.y), width: u(b.w), height: u(b.h) }}
          />
        ) : (
          <i
            key={i}
            className="reader-redact"
            aria-hidden="true"
            style={{ left: u(b.x + ox), top: u(b.y), width: u(b.w), height: u(b.h) }}
          />
        ),
      )}
      {page.runs.map((r, i) => (
        <RunText key={i} r={ox ? { ...r, x: r.x + ox } : r} />
      ))}
    </>
  );
}

/** The whole document as plain HTML: read aloud, and the narrow screen's sheet. */
function DocText({ doc, tabbable }: { doc: ReadDoc; tabbable: boolean }) {
  const tab = tabbable ? undefined : -1;
  const out: ReactNode[] = [];
  doc.blocks.forEach((b: Block, i) => {
    switch (b.t) {
      case "title":
        out.push(
          <h2 key={i} className="reader-doc-title">
            {b.text}
          </h2>,
        );
        break;
      case "line":
        out.push(
          <p key={i} className="reader-doc-line">
            {b.text}
          </p>,
        );
        break;
      case "para":
        out.push(
          <p key={i} className={b.lead ? "reader-doc-lead" : undefined}>
            {b.text}
          </p>,
        );
        break;
      case "bullets":
        out.push(
          <ul key={i}>
            {b.items.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>,
        );
        break;
      case "image":
        // eslint-disable-next-line @next/next/no-img-element
        out.push(<img key={i} src={b.src} alt={b.alt} width={b.w} height={b.h} loading="lazy" />);
        break;
      case "links":
        out.push(
          <ul key={i} className="reader-doc-links">
            {b.items.map((l) => (
              <li key={l.href}>
                <a
                  href={l.href}
                  tabIndex={tab}
                  {...(l.href.startsWith("mailto:") ? {} : { target: "_blank", rel: "noopener" })}
                >
                  {l.label}: {l.value}
                </a>
              </li>
            ))}
          </ul>,
        );
        break;
      case "redact":
        out.push(
          <p key={i} className="reader-doc-redact">
            The rest is redacted.
          </p>,
        );
        break;
      case "break":
        break;
    }
  });
  return (
    <>
      {out}
      {doc.link && (
        <p className="reader-doc-more">
          <Link href={doc.link.href} tabIndex={tab}>
            {doc.link.label} →
          </Link>
        </p>
      )}
    </>
  );
}

interface FaceProps {
  face: Pick<ReadFace, "key" | "pages" | "w" | "h" | "cols" | "theme">;
  view: number;
  edge: "prev" | "next" | "both" | null;
  canPrev: boolean;
  canNext: boolean;
  onTurn: (dir: 1 | -1) => void;
  register: (key: string, el: HTMLDivElement | null) => void;
}

function Face({ face, view, edge, canPrev, canNext, onTurn, register }: FaceProps) {
  const colW = face.w / face.cols;
  const ink = INK[face.theme];
  return (
    <div
      ref={(el) => register(face.key, el)}
      className="reader-face"
      data-key={face.key}
      data-view={view}
      data-theme={face.theme}
      style={
        {
          "--w": face.w,
          "--h": face.h,
          "--ink-ink": ink.ink,
          "--ink-soft": ink.soft,
          "--ink-accent": ink.accent,
          "--ink-faint": ink.faint,
        } as CSSProperties
      }
    >
      {face.pages.map((p, i) => (
        <PageInk key={`${view}-${i}`} page={p} ox={i * colW} />
      ))}
      {(edge === "prev" || edge === "both") && canPrev && (
        <button
          type="button"
          className="reader-edge reader-edge-prev"
          aria-label="Previous page"
          onClick={() => onTurn(-1)}
        >
          <span aria-hidden="true">‹</span>
        </button>
      )}
      {(edge === "next" || edge === "both") && canNext && (
        <button type="button" className="reader-edge reader-edge-next" aria-label="Next page" onClick={() => onTurn(1)}>
          <span aria-hidden="true">›</span>
        </button>
      )}
    </div>
  );
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

export default function Sheet({ core, hostRef }: { core: RoomCore; hostRef: RefObject<HTMLDivElement | null> }) {
  const [reading, setReading] = useState<Reading | null>(core.reading);
  const [st, setSt] = useState<ReadState | null>(null);
  const faceEls = useRef(new Map<string, HTMLDivElement>());
  const rootRef = useRef<HTMLDivElement>(null);
  const lastFocus = useRef<Element | null>(null);
  const shown = useRef<number>(-1);
  const closeRef = useRef<HTMLButtonElement>(null);
  const captionRef = useRef<HTMLDivElement>(null);

  // the reading controller exists once the room has loaded
  useEffect(() => {
    const pick = () => setReading(core.reading);
    pick();
    const off = core.events.on("ready", () => window.setTimeout(pick, 0));
    return off;
  }, [core]);

  useEffect(() => {
    if (!reading) return;
    // changes arrive from inside the frame loop: React hears of them a tick later
    let timer = 0;
    const off = reading.subscribe(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setSt(reading.state()), 0);
    });
    timer = window.setTimeout(() => setSt(reading.state()), 0);
    return () => {
      off();
      window.clearTimeout(timer);
    };
  }, [reading]);

  const open = !!st?.propId && !!st.doc;
  // what assistive technology hears: what opened, and which page it is on
  const said = st?.doc ? (st.views > 1 ? `${st.doc.title}. Page ${st.view + 1} of ${st.views}.` : st.doc.title) : "";
  const narrow = !!st?.narrow;
  const propId = st?.propId ?? null;

  // per drawn frame: each face's text onto its page's corners (transform only; no layout reads)
  useEffect(() => {
    if (!reading) return;
    const place = () => {
      const faces = reading.faces();
      const want = reading.state().view;
      let showing = faces.length > 0 && !reading.state().narrow;
      const els = faceEls.current;
      for (const el of els.values()) {
        const f = faces.find((x) => x.key === el.dataset.key);
        if (!f || Number(el.dataset.view) !== want) {
          showing = false;
          break;
        }
      }
      for (const [key, el] of els) {
        const f = faces.find((x) => x.key === key);
        if (!showing || !f) {
          if (el.dataset.on !== "0") el.dataset.on = "0";
          continue;
        }
        const [tl, tr, br, bl] = f.corners as [[number, number], [number, number], [number, number], [number, number]];
        // units to CSS pixels at about the size it is drawn: the text rasterises near scale 1
        const hPx = (Math.hypot(bl[0] - tl[0], bl[1] - tl[1]) + Math.hypot(br[0] - tr[0], br[1] - tr[1])) / 2;
        const unit = Math.max(0.05, hPx / f.h);
        const prev = Number(el.dataset.u ?? 0);
        if (Math.abs(prev - unit) / unit > 0.04) {
          el.dataset.u = String(unit);
          el.style.setProperty("--u", `${unit}px`);
        }
        const k = Number(el.dataset.u);
        const m = quadMatrix(f.w * k, f.h * k, f.corners);
        if (!m) {
          el.dataset.on = "0";
          continue;
        }
        el.style.transform = m;
        if (el.dataset.on !== "1") el.dataset.on = "1";
      }
      const v = showing ? want : -1;
      // the close chip below the lower right of what is being read, the caption by its object;
      // both screen-sized and kept inside the window
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const chip = closeRef.current;
      const cap = captionRef.current;
      const at = reading.anchor();
      let corner: [number, number] | null = null;
      if (showing) {
        let x = -Infinity;
        let y = -Infinity;
        for (const f of faces)
          for (const [cx, cy] of f.corners) {
            x = Math.max(x, cx);
            y = Math.max(y, cy);
          }
        corner = [x, y];
      }
      if (cap) {
        if (at && reading.state().kind === "caption") {
          const cw = cap.offsetWidth || 240;
          const ch = cap.offsetHeight || 30;
          // beside the object where there is room, else under it (over it at the foot of the window)
          let cx: number;
          let cy = (at.y0 + at.y1) / 2 - ch / 2;
          if (at.x1 + 18 + cw < vw - 16) cx = at.x1 + 18;
          else if (at.x0 - 18 - cw > 16) cx = at.x0 - 18 - cw;
          else {
            cx = (at.x0 + at.x1) / 2 - cw / 2;
            cy = at.y1 + 16 + ch < vh - 90 ? at.y1 + 16 : at.y0 - 16 - ch;
          }
          cx = clamp(cx, 16, vw - cw - 16);
          cy = clamp(cy, 84, vh - ch - 90);
          cap.style.transform = `translate3d(${Math.round(cx)}px, ${Math.round(cy)}px, 0)`;
          corner = [cx + cw, cy + ch];
          if (cap.dataset.on !== "1") cap.dataset.on = "1";
        } else if (cap.dataset.on !== "0") cap.dataset.on = "0";
      }
      if (chip) {
        if (corner && !reading.state().narrow) {
          const w = chip.offsetWidth || 90;
          const h = chip.offsetHeight || 28;
          const x = clamp(corner[0] - w, 16, vw - w - 16);
          const y = clamp(corner[1] + 14, 84, vh - h - 84);
          chip.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
          if (chip.dataset.on !== "1") chip.dataset.on = "1";
        } else if (chip.dataset.on !== "0") chip.dataset.on = "0";
      }
      if (v !== shown.current) {
        shown.current = v;
        reading.setOverlay(v);
      }
    };
    const off = core.onFrame(place);
    return () => {
      off();
      shown.current = -1;
      reading.setOverlay(-1);
    };
  }, [core, reading]);

  // keys: turn pages; the arrows are not for walking while a page is open
  useEffect(() => {
    if (!reading || !open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t instanceof Element && t.closest("input, textarea, select, [contenteditable]")) return;
      if (KEY_NEXT.has(e.key) || KEY_PREV.has(e.key)) {
        e.preventDefault();
        e.stopPropagation();
        reading.turn(KEY_NEXT.has(e.key) ? 1 : -1);
      }
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [reading, open]);

  // focus: into the reading on open (keys stop walking), back where it was on close
  useEffect(() => {
    const host = hostRef.current;
    if (propId) {
      if (!lastFocus.current) lastFocus.current = document.activeElement;
      rootRef.current?.focus({ preventScroll: true });
      if (host && narrow) host.dataset.sheet = "1";
      return;
    }
    if (host) delete host.dataset.sheet;
    const back = lastFocus.current;
    lastFocus.current = null;
    const active = document.activeElement;
    const adrift = !active || active === document.body || !!rootRef.current?.contains(active);
    if (adrift && back instanceof HTMLElement && back.isConnected) back.focus({ preventScroll: true });
    else if (adrift) host?.focus({ preventScroll: true });
  }, [propId, narrow, hostRef]);

  // a swipe across the pages turns them
  const swipe = useRef<{ x: number; y: number; id: number } | null>(null);

  if (!reading || !st || !open) {
    return (
      <div className="reader-live" aria-live="polite">
        {said}
      </div>
    );
  }
  const doc = st.doc!;
  const onTurn = (dir: 1 | -1) => reading.turn(dir);
  const onBack = () => void core.back();
  const canPrev = st.view > 0;
  const canNext = st.view < st.views - 1;
  const register = (key: string, el: HTMLDivElement | null) => {
    if (el) faceEls.current.set(key, el);
    else faceEls.current.delete(key);
  };

  const close = (
    <button type="button" className="reader-close" onClick={onBack}>
      Close <kbd>Esc</kbd>
    </button>
  );

  // the faces of this view, rendered ahead so they are ready the frame the page comes to rest
  const plan = reading.facesPlan();
  return (
    <div
      ref={rootRef}
      className="reader"
      role="dialog"
      aria-modal="false"
      aria-label={doc.title}
      data-narrow={narrow ? "1" : "0"}
      data-prop={st.propId ?? undefined}
      tabIndex={-1}
      onPointerDown={(e) => {
        swipe.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
      }}
      onPointerUp={(e) => {
        const s = swipe.current;
        swipe.current = null;
        if (!s || s.id !== e.pointerId) return;
        const dx = e.clientX - s.x;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(e.clientY - s.y) * 1.4) reading.turn(dx < 0 ? 1 : -1);
      }}
    >
      {!narrow && st.caption && (
        <div ref={captionRef} className="reader-caption" data-on="0">
          <p className="reader-caption-line" aria-hidden="true">
            {st.caption.line}
          </p>
          {st.caption.link && (
            <Link className="reader-caption-link" href={st.caption.link.href}>
              {st.caption.link.label} →
            </Link>
          )}
        </div>
      )}
      {!narrow && (
        <button ref={closeRef} type="button" className="reader-close reader-float" data-on="0" onClick={onBack}>
          Close <kbd>Esc</kbd>
        </button>
      )}
      {!narrow && (
        <div className="reader-faces">
          {plan.map((f) => (
            <Face
              key={f.key}
              face={f}
              view={st.view}
              edge={st.kind === "book" ? (f.key === "left" ? "prev" : "next") : "both"}
              canPrev={canPrev}
              canNext={canNext}
              onTurn={onTurn}
              register={register}
            />
          ))}
        </div>
      )}
      <article className="reader-doc" data-theme={st.kind === "screen" ? "screen" : "paper"}>
        {narrow && (
          <div className="reader-doc-bar">
            {st.views > 1 && (
              <span className="reader-doc-turn">
                <button
                  type="button"
                  onClick={() => onTurn(-1)}
                  disabled={!canPrev}
                  aria-label="Previous page on the object"
                >
                  ‹
                </button>
                <button
                  type="button"
                  onClick={() => onTurn(1)}
                  disabled={!canNext}
                  aria-label="Next page on the object"
                >
                  ›
                </button>
              </span>
            )}
            {close}
          </div>
        )}
        <DocText doc={doc} tabbable={narrow} />
      </article>
      <div className="reader-live" aria-live="polite">
        {said}
      </div>
    </div>
  );
}
