"use client";

import Link from "next/link";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import ScreamGate, { nextLevel } from "@/components/ScreamGate";
import type { Room } from "@/components/LiminalSpace";
import { channels, PROJECT_COUNT, type Channel } from "./channels";
import { GEO, Television, type Cam } from "./engine";
import { fontsReady } from "./paint";
import { Remote } from "./Remote";
import { DESK, PHONE } from "./remote-geo";
import type { RemoteView } from "./remote-view";
import { useTapes } from "./useTapes";

/* One television. Every project and every personal thing is a channel on it. */

const N = channels.length;
const ZOOM_MS = 900;
const TAPE = "/room/video/tv-horror";

const calm = () => (matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth") as ScrollBehavior;

type Layout = {
  phone: boolean;
  /** a phone on its side: the set on the left, the words and the remote on the right */
  side: boolean;
  w: number;
  h: number;
  room: Cam;
  guide: Cam;
  canvasW: number;
  canvasH: number;
  /** how far the bottom of the picture fades into the page */
  fade: number;
  vars: CSSProperties;
  remote: CSSProperties;
};

function layout(w: number, h: number): Layout {
  const [tl, , br, bl] = GEO.glass;
  const phone = w < 900 || w / h < 1.05;
  const gx = (bl[0] + br[0]) / 2,
    gy = (tl[1] + br[1]) / 2;
  if (phone) return handset(w, h);
  const s = Math.min(w / 1600, h / 1000);
  const text = Math.min(470, 455 * s + 10),
    gap = 74 * s;
  const all = (GEO.right - GEO.left) * s + gap + text;
  const room = { s, x: (w - all) / 2 - GEO.left * s, y: Math.max(0, (h - 1000 * s) * 0.35) };
  const S = Math.max(w / ((br[0] - bl[0]) * 0.9), h / ((br[1] - tl[1]) * 0.9));
  const guide = { s: S, x: w / 2 - gx * S, y: h / 2 - gy * S };
  // the remote is held in the lower right, under the words, its grip off the bottom of the screen
  const rw = 526 * s,
    rh = (rw * DESK.h) / DESK.w,
    seen = 362 * s;
  const remote = {
    left: room.x + GEO.right * s + gap + text / 2 - rw / 2,
    top: h - seen - DESK.top * rh,
    width: rw,
    height: rh,
  };
  const vars = {
    "--tx": `${room.x + GEO.right * s + gap}px`,
    "--tw": `${text}px`,
    "--ty": `${room.y + GEO.glass[0][1] * s}px`,
    "--tb": `${seen + 14}px`,
  } as CSSProperties;
  return { phone, side: false, w, h, room, guide, canvasW: w, canvasH: h, fade: 0, vars, remote };
}

/** phones and upright tablets: the set, the words for it, and the remote held at the bottom of the screen */
function handset(w: number, h: number): Layout {
  const wide = GEO.right - GEO.left,
    tall = GEO.bottom - GEO.top;
  const mast = w <= 760 ? 74 : 56; // --mh-h
  const side = w / h >= 1.2;
  // the body of the remote fills this much of its picture
  const body = 0.932;
  const lift = (rw: number) => Math.round(((rw * PHONE.h) / PHONE.w) * (1 - PHONE.top) + 4);
  const edge = 18;
  if (side) {
    const text = Math.min(340, Math.max(240, w * 0.4)),
      gap = 34;
    const col = w - edge - text,
      room4 = col - gap - edge;
    const s = Math.min(room4 / wide, (h - mast - 30) / tall);
    const room = {
      s,
      x: edge + (room4 - wide * s) / 2 - GEO.left * s,
      y: mast + (h - mast - tall * s) / 2 - GEO.top * s,
    };
    const rw = text / body;
    return {
      phone: true,
      side,
      w,
      h,
      room,
      guide: room,
      canvasW: Math.round(col),
      canvasH: h,
      fade: 24,
      vars: {
        "--mast": `${mast}px`,
        "--tx": `${col}px`,
        "--tw": `${text}px`,
        "--rh": `${lift(rw)}px`,
      } as CSSProperties,
      remote: { left: col - (rw - text) / 2, right: "auto", width: rw, height: (rw * PHONE.h) / PHONE.w },
    };
  }
  const s = Math.min(w - 24, 714) / wide;
  // a taller screen gives the set a little more air above it
  const air = Math.min(56, Math.max(18, 18 + (h - 740) * 0.2));
  const foot = h < 740 ? 34 : 48;
  const y = mast + air - GEO.top * s;
  const room = { s, x: w / 2 - ((GEO.left + GEO.right) / 2) * s, y };
  const rw = Math.min(w - 6, 430);
  const tx = Math.max(edge, (w - wide * s) / 2);
  return {
    phone: true,
    side,
    w,
    h,
    room,
    guide: room,
    canvasW: w,
    canvasH: Math.round(GEO.bottom * s + y + foot),
    fade: foot,
    vars: {
      "--mast": `${mast}px`,
      "--tx": `${tx}px`,
      "--tw": `${Math.min(w - tx * 2, 640)}px`,
      "--rh": `${lift(rw)}px`,
    } as CSSProperties,
    remote: { width: rw, height: (rw * PHONE.h) / PHONE.w },
  };
}

/* On a phone the guide is a place you can go Back from, so it has its own entry in the browser's history. */
const GUIDE = "tvGuide";
const marked = () => !!(history.state as Record<string, unknown> | null)?.[GUIDE];

const fromHash = () => channels.findIndex((c) => c.slug === decodeURIComponent(location.hash.slice(1)));

export default function Channels() {
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const [lit, setLit] = useState(false);
  const [flat, setFlat] = useState(false);
  const [lay, setLay] = useState<Layout | null>(null);
  const [rolling, setRolling] = useState(false);
  const [away, setAway] = useState<{ mode: "liminal"; room: Room } | null>(null);
  const tapes = useTapes();
  const view = useRef<RemoteView | null>(null);
  const onView = useCallback((v: RemoteView | null) => {
    view.current = v;
  }, []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const guide = useRef<HTMLDivElement>(null);
  const tiles = useRef<HTMLDivElement>(null);
  const tv = useRef<Television | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const live = useRef({ at: 0, open: false, away: false, lay: null as Layout | null });
  const trip = useRef({ pushed: false, closing: false, pick: null as number | null, stale: false });
  const ch = channels[at];

  useEffect(() => {
    live.current.away = !!away;
  }, [away]);

  // ── the set ──
  useEffect(() => {
    const el = canvas.current!;
    let gone = false,
      set: Television | null = null;
    const measure = () => {
      const root = document.documentElement;
      // turning a phone upright can zoom the page out for a moment, which inflates innerHeight
      const l = layout(root.clientWidth, Math.min(window.innerHeight, root.clientHeight));
      const old = live.current.lay;
      // a phone's address bar coming and going is not a new layout
      if (old?.phone && l.phone && old.w === l.w && old.side === l.side && Math.abs(old.h - l.h) < 140) return;
      live.current.lay = l;
      setLay(l);
      if (!set) return;
      set.size(l.canvasW, l.canvasH, Math.min(window.devicePixelRatio || 1, 2), l.fade, l.phone);
      set.look(live.current.open && !l.phone ? l.guide : l.room, live.current.open && !l.phone ? 1 : 0, 0);
    };
    measure();
    // come back to, or reloaded, with the guide up
    if (live.current.lay?.phone && marked()) {
      trip.current.pushed = live.current.open = true;
      setOpen(true);
    }
    void fontsReady().then(() => {
      if (gone) return;
      try {
        set = new Television(el, window.innerWidth < 900, () => setLit(true));
      } catch {
        setFlat(true);
        setLit(true);
        return;
      }
      tv.current = set;
      set.onLight = (c) => view.current?.light(c);
      set.onCam = (cam, dim) => {
        const g = guide.current,
          l = live.current.lay;
        if (!g || !l || l.phone) return;
        // the guide is painted on the glass: same camera, same move
        const k = cam.s / l.guide.s;
        const show = Math.max(0, dim * 1.6 - 0.6);
        g.style.transform =
          k > 0.9999 ? "none" : `translate(${cam.x - l.guide.x * k}px,${cam.y - l.guide.y * k}px) scale(${k})`;
        g.style.opacity = String(show);
        g.style.visibility = show > 0 ? "visible" : "hidden";
      };
      const first = Math.max(0, fromHash());
      live.current.at = first;
      setAt(first);
      const l = live.current.lay!;
      set.size(l.canvasW, l.canvasH, Math.min(window.devicePixelRatio || 1, 2), l.fade, l.phone);
      set.look(l.room, 0, 0);
      set.tune(channels[first], first, 0, true);
      set.warm([channels[(first + 1) % N], channels[(first + N - 1) % N]]);
    });
    const scrolled = () => {
      if (live.current.lay?.phone) set?.scrolled();
    };
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", scrolled, { passive: true });
    return () => {
      gone = true;
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", scrolled);
      set?.destroy();
      tv.current = null;
    };
  }, []);

  const quiet = useCallback(() => {
    if (video.current) {
      video.current.pause();
      tv.current?.stop();
    }
    setRolling(false);
  }, []);

  const { stop: stopTape } = tapes;
  const tune = useCallback(
    (i: number, dir: number) => {
      const to = (i + N) % N;
      if (to === live.current.at) return;
      quiet();
      stopTape();
      live.current.at = to;
      setAt(to);
      tv.current?.tune(channels[to], to, dir);
      tv.current?.warm([channels[(to + 1) % N], channels[(to + N - 1) % N]]);
      // while the guide is up the address belongs to it; the page under it is put right when it closes
      if (marked()) trip.current.stale = true;
      else history.replaceState(null, "", `#${channels[to].slug}`);
    },
    [quiet, stopTape],
  );
  const step = useCallback((d: number) => tune(live.current.at + d, d), [tune]);

  const set = useCallback((on: boolean) => {
    const l = live.current.lay;
    if (!l || on === live.current.open) return;
    live.current.open = on;
    setOpen(on);
    if (!l.phone) tv.current?.look(on ? l.guide : l.room, on ? 1 : 0, ZOOM_MS);
  }, []);
  const show = useCallback(
    (on: boolean) => {
      const l = live.current.lay,
        t = trip.current;
      if (!l || on === live.current.open) return;
      if (on && l.phone) {
        // the page under the guide keeps its own place; the browser must not move it on the way back
        history.scrollRestoration = "manual";
        history.pushState({ [GUIDE]: true }, "");
        t.pushed = true;
        set(true);
      } else if (!on && marked()) {
        if (t.closing) return;
        t.closing = true;
        history.back();
      } else set(on);
    },
    [set],
  );

  // every way of closing the phone's guide ends here: its key, its cross, Escape, a channel, or Back
  useEffect(() => {
    const pop = () => {
      const t = trip.current;
      if (!t.pushed && !marked()) return;
      const on = marked() && !!live.current.lay?.phone;
      t.closing = false;
      t.pushed = on;
      set(on);
      if (on) return;
      setTimeout(() => (history.scrollRestoration = "auto"), 120);
      const i = t.pick;
      t.pick = null;
      if (i !== null) tune(i, i > live.current.at ? 1 : -1);
      else if (t.stale) history.replaceState(null, "", `#${channels[live.current.at].slug}`);
      t.stale = false;
    };
    addEventListener("popstate", pop);
    return () => {
      removeEventListener("popstate", pop);
      history.scrollRestoration = "auto";
    };
  }, [set, tune]);

  const pick = (i: number) => {
    if (live.current.lay?.phone) scrollTo({ top: 0, behavior: "instant" });
    if (marked()) {
      trip.current.pick = i;
      return show(false);
    }
    tune(i, i > live.current.at ? 1 : -1);
    show(false);
  };

  // the phone's guide covers the page: hold the page still, and stop drawing the set behind it
  const covered = !!lay?.phone && (open || !!away);
  useEffect(() => {
    if (!covered) return;
    const root = document.documentElement;
    root.style.overflow = "hidden";
    const t = setTimeout(() => tv.current?.hold(true), 280);
    return () => {
      root.style.overflow = "";
      clearTimeout(t);
      tv.current?.hold(false);
    };
  }, [covered]);

  // and it opens where the current channel can be seen
  const seen = useRef(false);
  useEffect(() => {
    const box = tiles.current,
      l = live.current.lay;
    if (!open || !box || !l?.phone) {
      seen.current = false;
      return;
    }
    const tile = box.querySelector("[aria-current]")?.getBoundingClientRect();
    const top = box.getBoundingClientRect().top;
    const end = l.side ? innerHeight : innerHeight - parseFloat(getComputedStyle(box).scrollPaddingBottom);
    if (tile && (tile.top < top || tile.bottom > end))
      box.scrollBy({
        top: (tile.top + tile.bottom - top - end) / 2,
        behavior: seen.current ? calm() : "instant",
      });
    seen.current = true;
  }, [open, at]);

  // ── keys and wheel ──
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (live.current.away || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "Escape") return show(false);
      if (live.current.open) return;
      const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      if (!d || (live.current.lay?.phone && e.key.match(/Up|Down/))) return;
      e.preventDefault();
      step(d);
    };
    let sum = 0,
      last = 0,
      free = 0;
    const wheel = (e: globalThis.WheelEvent) => {
      const l = live.current;
      if (l.lay?.phone || l.away || l.open || e.ctrlKey) return;
      const box = (e.target as Element).closest?.("[data-scrolls]");
      if (box && box.scrollHeight > box.clientHeight + 1) return;
      e.preventDefault();
      const n = performance.now();
      if (n - last > 180) sum = 0;
      last = n;
      sum += Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      // one notch of a wheel, or one flick of a trackpad, is one channel
      if (n < free || Math.abs(sum) < 40) return;
      free = n + 620;
      step(sum > 0 ? 1 : -1);
      sum = 0;
    };
    const hash = () => {
      const i = fromHash();
      if (i >= 0) {
        show(false);
        tune(i, i > live.current.at ? 1 : -1);
      }
    };
    addEventListener("hashchange", hash);
    addEventListener("keydown", key);
    addEventListener("wheel", wheel, { passive: false });
    return () => {
      removeEventListener("hashchange", hash);
      removeEventListener("keydown", key);
      removeEventListener("wheel", wheel);
    };
  }, [show, step, tune]);

  useLayoutEffect(() => {
    const g = guide.current;
    if (!g || !lay) return;
    if (lay.phone) g.removeAttribute("style");
  }, [lay]);

  // ── what each channel does ──
  const song = tapes.on?.song;
  useEffect(() => {
    if (ch.kind === "music") tv.current?.retitle(song);
  }, [song, ch]);

  const roll = () => {
    if (rolling) return quiet();
    const v = (video.current ??= document.createElement("video"));
    v.playsInline = true;
    v.volume = 0.6;
    v.onended = quiet;
    if (!v.src) v.src = v.canPlayType("video/webm") ? `${TAPE}.webm` : `${TAPE}.mp4`;
    setRolling(true);
    tv.current?.play(v).catch(quiet);
  };

  // ── the remote ──
  const typing = useRef({ text: "", timer: 0 });
  useEffect(() => {
    const t = typing.current;
    return () => clearTimeout(t.timer);
  }, []);
  /** change channel from the set or the remote; a phone's page goes back up to the set first */
  const go = (d: number) => {
    if (!live.current.lay?.phone || live.current.open || scrollY < 8) return step(d);
    scrollTo({ top: 0, behavior: calm() });
    const from = performance.now();
    const wait = () => {
      if (scrollY < 2 || performance.now() - from > 450) step(d);
      else requestAnimationFrame(wait);
    };
    requestAnimationFrame(wait);
  };
  const digit = (d: string) => {
    const t = typing.current;
    clearTimeout(t.timer);
    t.text += d;
    const n = Number(t.text);
    const done = () => {
      t.text = "";
      if (n >= 1 && n <= N && n - 1 !== live.current.at) tune(n - 1, n - 1 > live.current.at ? 1 : -1);
      else tv.current?.typed(null);
    };
    tv.current?.typed(n);
    // only a 0 or a 1 can be the start of a longer number
    if (t.text.length > 1 || n > 1) return done();
    t.timer = window.setTimeout(done, 1100);
  };
  const press = (key: string) => {
    if (/^\d$/.test(key)) return digit(key);
    clearTimeout(typing.current.timer);
    if (typing.current.text) {
      typing.current.text = "";
      tv.current?.typed(null);
    }
    if (key === "up") return go(1);
    if (key === "down") return go(-1);
    if (key === "play") return ch.kind === "music" ? tapes.toggle() : roll();
    show(!live.current.open);
  };
  const playing = ch.kind === "music" ? !!tapes.on : rolling;
  const playKey = ch.kind === "music" || ch.kind === "horror" ? (playing ? "Pause" : "Play") : null;

  const enter = () => setAway({ mode: "liminal", room: ch.kind === "scrambled" ? "neon" : nextLevel() });

  // ── swipe on the glass, turn on the dial ──
  const grab = useRef<{ x: number; y: number } | null>(null);
  const down = (e: PointerEvent) => {
    grab.current = { x: e.clientX, y: e.clientY };
  };
  const up = (e: PointerEvent) => {
    const g = grab.current;
    grab.current = null;
    if (!g) return;
    const dx = e.clientX - g.x,
      dy = e.clientY - g.y;
    if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.3) go(dx < 0 ? 1 : -1);
  };
  const turn = useRef<{ a: number; sum: number } | null>(null);
  const angle = (e: PointerEvent) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2);
  };
  const turned = useRef(false);

  const spot = (x: number, y: number, w: number, h: number): CSSProperties | undefined =>
    lay
      ? {
          left: lay.room.x + x * lay.room.s,
          top: lay.room.y + y * lay.room.s,
          width: w * lay.room.s,
          height: h * lay.room.s,
        }
      : undefined;
  const k = GEO.knob;

  return (
    <div
      className={`tv${lay?.phone ? " is-phone" : ""}${lay?.side ? " is-side" : ""}${open ? " is-open" : ""}${lit ? " is-lit" : ""}`}
      style={lay?.vars}
    >
      <h1 className="tv-hide">Index</h1>
      <div className="tv-set" style={lay ? { height: lay.canvasH, width: lay.canvasW } : undefined}>
        <canvas
          ref={canvas}
          className="tv-canvas"
          aria-hidden
          onPointerDown={down}
          onPointerUp={up}
          onPointerCancel={() => {
            grab.current = null;
          }}
        />
        {flat && <FlatSet ch={ch} style={spot(300, 195, 568, 432)} />}
        <button
          type="button"
          className="tv-dial"
          aria-label="Next channel"
          tabIndex={open ? -1 : 0}
          style={spot(k[0] - 72, k[1] - 72, 144, 144)}
          onPointerDown={(e) => {
            turned.current = false;
            // under a thumb the dial is too small to turn: a drag there is the page being scrolled
            if (lay?.phone && e.pointerType === "touch") return;
            e.currentTarget.setPointerCapture(e.pointerId);
            turn.current = { a: angle(e), sum: 0 };
          }}
          onPointerMove={(e) => {
            const t = turn.current;
            if (!t) return;
            const a = angle(e);
            t.sum += Math.atan2(Math.sin(a - t.a), Math.cos(a - t.a));
            t.a = a;
            if (Math.abs(t.sum) > 0.42) {
              step(t.sum > 0 ? 1 : -1);
              t.sum = 0;
              turned.current = true;
            }
          }}
          onPointerUp={() => {
            turn.current = null;
          }}
          onPointerCancel={() => {
            turn.current = null;
          }}
          onClick={() => {
            if (!turned.current) go(1);
            turned.current = false;
          }}
        />
      </div>

      <section className="tv-side" inert={open} aria-live="polite">
        <div className="tv-text" key={ch.slug} data-scrolls>
          <h2 className="tv-hide">{ch.title}</h2>
          {ch.lead && <p className="tv-lead">{ch.lead}</p>}
          {ch.kind === "project" &&
            ch.body?.map((b) => (
              <p key={b} className="tv-body">
                {b}
              </p>
            ))}
          {ch.award && <p className="tv-award">{ch.award}</p>}
          {ch.kind === "music" && (
            <div className="tv-tapes">
              {tapes.tapes.map((t, i) => {
                const on = tapes.on?.tape === i;
                return (
                  <button
                    key={t.name}
                    type="button"
                    className="tv-act"
                    aria-pressed={on}
                    onClick={() => (on ? tapes.stop() : void tapes.play(i))}
                  >
                    <Mark on={on} />
                    {t.name}
                  </button>
                );
              })}
            </div>
          )}
          {ch.kind === "horror" && (
            <button type="button" className="tv-act" aria-pressed={rolling} onClick={roll}>
              <Mark on={rolling} />
              {rolling ? "Stop the tape" : "Play the tape"}
            </button>
          )}
          {ch.kind === "luca" && (
            <Link className="tv-act" href="/luca">
              See all his photos
            </Link>
          )}
          {ch.kind === "stare" && (
            <Link className="tv-act" href="/stare">
              Full screen
            </Link>
          )}
          {(ch.kind === "backrooms" || ch.kind === "scrambled") && (
            <button type="button" className="tv-act" onClick={enter}>
              Open
            </button>
          )}
        </div>
      </section>

      <div
        ref={guide}
        className="tv-guide"
        inert={!open}
        role="dialog"
        aria-label="All channels"
        onClick={(e) => {
          if (!lay?.phone && !(e.target as Element).closest("button")) show(false);
        }}
      >
        {lay?.phone && (
          <div className="tv-guide-top">
            <h2>All channels</h2>
            <button type="button" aria-label="Close" onClick={() => show(false)}>
              <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden>
                <path d="M4 4l16 16M20 4L4 20" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        )}
        <div className="tv-guide-in" ref={tiles}>
          <ul className="tv-grid is-work" aria-label="Projects">
            {channels.slice(0, PROJECT_COUNT).map((c, i) => (
              <Tile key={c.slug} c={c} big={!i && !!lay && !lay.phone} on={i === at} pick={() => pick(i)} />
            ))}
          </ul>
          <ul className="tv-grid is-life" aria-label="Personal">
            {channels.slice(PROJECT_COUNT).map((c, i) => (
              <Tile key={c.slug} c={c} on={i + PROJECT_COUNT === at} pick={() => pick(i + PROJECT_COUNT)} />
            ))}
          </ul>
        </div>
      </div>

      {lay && (
        <Remote
          key={lay.phone ? "phone" : "desk"}
          phone={lay.phone}
          style={lay.remote}
          hidden={(open && !lay.phone) || !!away}
          play={playKey}
          press={press}
          onView={onView}
        />
      )}

      {away && <ScreamGate mode={away.mode} room={away.room} back="Back" onClose={() => setAway(null)} />}
    </div>
  );
}

function Tile({ c, big, on, pick }: { c: Channel; big?: boolean; on: boolean; pick: () => void }) {
  return (
    <li>
      <button type="button" className="tv-tile" aria-current={on || undefined} onClick={pick}>
        <span className="tv-shot">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={(big && c.pics[0]?.src) || c.thumb}
            alt=""
            width={560}
            height={420}
            loading="lazy"
            decoding="async"
          />
        </span>
        <span className="tv-name">{c.title}</span>
      </button>
    </li>
  );
}

/** no WebGL: the picture and its name, plainly */
function FlatSet({ ch, style }: { ch: Channel; style?: CSSProperties }) {
  return (
    <div className="tv-flat" style={style}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={ch.pics[0]?.src ?? ch.thumb} alt="" />
      <span>{ch.title}</span>
    </div>
  );
}

const Mark = ({ on }: { on: boolean }) => (
  <svg viewBox="0 0 20 20" width="18" height="18" aria-hidden>
    {on ? (
      <path d="M4 3h4v14H4zM12 3h4v14h-4z" fill="currentColor" />
    ) : (
      <path d="M4 2.5v15L17 10z" fill="currentColor" />
    )}
  </svg>
);
