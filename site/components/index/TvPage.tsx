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
  w: number;
  h: number;
  room: Cam;
  guide: Cam;
  canvasH: number;
  vars: CSSProperties;
  remote: CSSProperties;
};

function layout(w: number, h: number): Layout {
  const [tl, , br, bl] = GEO.glass;
  const phone = w < 900 || w / h < 1.05;
  const gx = (bl[0] + br[0]) / 2,
    gy = (tl[1] + br[1]) / 2;
  if (phone) {
    const s = Math.min(w, 760) / 932;
    const y = (w <= 760 ? 88 : 76) - GEO.top * s;
    const rw = Math.min(w - 6, 430);
    const room = { s, x: w / 2 - ((GEO.left + GEO.right) / 2) * s, y };
    return {
      phone,
      w,
      h,
      room,
      guide: room,
      canvasH: Math.round(GEO.bottom * s + y + 62),
      vars: {},
      remote: { width: rw, height: (rw * PHONE.h) / PHONE.w },
    };
  }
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
  return { phone, w, h, room, guide, canvasH: h, vars, remote };
}

const fromHash = () => channels.findIndex((c) => c.slug === decodeURIComponent(location.hash.slice(1)));

export default function Channels() {
  const [at, setAt] = useState(0);
  const [open, setOpen] = useState(false);
  const [lit, setLit] = useState(false);
  const [flat, setFlat] = useState(false);
  const [lay, setLay] = useState<Layout | null>(null);
  const [past, setPast] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [away, setAway] = useState<{ mode: "liminal"; room: Room } | null>(null);
  const tapes = useTapes();
  const view = useRef<RemoteView | null>(null);
  const onView = useCallback((v: RemoteView | null) => {
    view.current = v;
  }, []);
  const canvas = useRef<HTMLCanvasElement>(null);
  const guide = useRef<HTMLDivElement>(null);
  const tv = useRef<Television | null>(null);
  const video = useRef<HTMLVideoElement | null>(null);
  const live = useRef({ at: 0, open: false, away: false, lay: null as Layout | null });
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
      const l = layout(document.documentElement.clientWidth, window.innerHeight);
      const old = live.current.lay;
      // a phone's address bar coming and going is not a new layout
      if (old && old.phone && l.phone && old.w === l.w) return;
      live.current.lay = l;
      setLay(l);
      if (!set) return;
      set.size(l.w, l.canvasH, Math.min(window.devicePixelRatio || 1, 2), l.phone ? 58 : 0, l.phone);
      set.look(live.current.open && !l.phone ? l.guide : l.room, live.current.open && !l.phone ? 1 : 0, 0);
    };
    measure();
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
      set.size(l.w, l.canvasH, Math.min(window.devicePixelRatio || 1, 2), l.phone ? 58 : 0, l.phone);
      set.look(l.room, 0, 0);
      set.tune(channels[first], first, 0, true);
      set.warm([channels[(first + 1) % N], channels[(first + N - 1) % N]]);
    });
    window.addEventListener("resize", measure);
    return () => {
      gone = true;
      window.removeEventListener("resize", measure);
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
      history.replaceState(null, "", `#${channels[to].slug}`);
    },
    [quiet, stopTape],
  );
  const step = useCallback((d: number) => tune(live.current.at + d, d), [tune]);

  const show = useCallback((on: boolean) => {
    const l = live.current.lay;
    if (!l || l.phone || on === live.current.open) return;
    live.current.open = on;
    setOpen(on);
    tv.current?.look(on ? l.guide : l.room, on ? 1 : 0, ZOOM_MS);
  }, []);

  const pick = (i: number) => {
    if (live.current.lay?.phone) {
      scrollTo({ top: 0, behavior: calm() });
      setTimeout(() => tune(i, i > live.current.at ? 1 : -1), 260);
      return;
    }
    tune(i, i > live.current.at ? 1 : -1);
    show(false);
  };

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

  // on a phone the words scroll under the masthead: once the set has gone, it needs a ground
  useEffect(() => {
    const on = () => setPast(!!live.current.lay?.phone && scrollY > live.current.lay.canvasH - 96);
    addEventListener("scroll", on, { passive: true });
    return () => removeEventListener("scroll", on);
  }, []);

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
  const top = (then: () => void) => {
    // on a phone the set may be scrolled away: bring it back before it changes
    if (!live.current.lay?.phone || scrollY < 120) return then();
    scrollTo({ top: 0, behavior: calm() });
    setTimeout(then, 260);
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
    if (key === "up") return top(() => step(1));
    if (key === "down") return top(() => step(-1));
    if (key === "play") return ch.kind === "music" ? tapes.toggle() : roll();
    if (!lay?.phone) return show(true);
    const g = guide.current!.getBoundingClientRect().top + scrollY - 60;
    scrollTo({ top: scrollY > g - 40 ? 0 : g, behavior: calm() });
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
    if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy) * 1.3) step(dx < 0 ? 1 : -1);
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
      className={`tv${lay?.phone ? " is-phone" : ""}${open ? " is-open" : ""}${lit ? " is-lit" : ""}${past ? " is-past" : ""}`}
      style={lay?.vars}
    >
      <h1 className="tv-hide">Index</h1>
      <div className="tv-set" style={lay ? { height: lay.canvasH } : undefined}>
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
            e.currentTarget.setPointerCapture(e.pointerId);
            turn.current = { a: angle(e), sum: 0 };
            turned.current = false;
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
            if (!turned.current) step(1);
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
        inert={!open && !lay?.phone}
        role={lay?.phone ? undefined : "dialog"}
        aria-label="All channels"
        onClick={(e) => {
          if (!(e.target as Element).closest("button")) show(false);
        }}
      >
        <div className="tv-guide-in">
          <ul className="tv-grid is-work" aria-label="Projects">
            {channels.slice(0, PROJECT_COUNT).map((c, i) => (
              <Tile key={c.slug} c={c} big={!i} on={i === at} pick={() => pick(i)} />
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
          hidden={open || !!away}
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
