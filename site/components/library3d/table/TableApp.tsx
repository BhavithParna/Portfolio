"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ScreamGate, { nextLevel } from "@/components/ScreamGate";
import type { Room } from "@/components/LiminalSpace";
import { lifeBooks, projectBooks, type BookSpec } from "../books";
import type { Faces } from "../paint";
import { paintProjectPages, type Page } from "../pages";
import Grain from "@/components/edition/Grain";
import { FORMAT, layoutFor } from "./layout";
import { readBox, stepInfo } from "./reading";
import { LOOK_MAX, type TableEvents, type TableStore } from "./TableScene";
import "./table.css";

/*
  /library, version c: the books above the clouds. The books hang in the night over the sea of
  cloud from the hero photograph, and the visitor glides past them along a path: the wheel, a drag
  up or down, or the arrow keys move along it (the next books come forward, the last step aside);
  a drag sideways turns the head a little, and the view leans toward the pointer. "Back to the
  start" returns to the first books.

  Clicking a book does what it does on the wall (LibraryApp.tsx): a project book comes to you
  and opens, with Previous page, Next page and Close set under it; the life books keep their old
  tricks. Without WebGL, a still of the scene and the books as a plain list that opens the printed
  pages flat.
*/

const TableScene = dynamic(() => import("./TableScene"), { ssr: false, loading: () => null });

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

function webglOk() {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

async function loadFaces(): Promise<Faces> {
  const fam = (v: string) => {
    const probe = document.createElement("span");
    probe.style.fontFamily = v;
    document.body.appendChild(probe);
    const f = getComputedStyle(probe).fontFamily || "Georgia, serif";
    probe.remove();
    return f;
  };
  const display = fam("var(--ed-display, var(--font-playfair, 'Playfair Display')), Georgia, serif");
  const body = fam("var(--ed-body, var(--font-newsreader, Newsreader)), Georgia, serif");
  await Promise.race([
    Promise.all([
      document.fonts.load(`400 48px ${display}`, "Library"),
      document.fonts.load(`500 48px ${display}`, "Library"),
      document.fonts.load(`italic 500 48px ${display}`, "Library"),
      document.fonts.load(`italic 400 48px ${display}`, "Library"),
      document.fonts.load(`400 36px ${body}`, "Library"),
      document.fonts.load(`italic 400 36px ${body}`, "Library"),
    ]).catch(() => null),
    new Promise((r) => setTimeout(r, 3000)),
  ]);
  return { display, body };
}

const isNarrow = () => window.innerWidth < 720 || window.innerWidth / window.innerHeight < 0.8;
/** bound as one series: every book the same format, only its thickness its own */
const bound = (b: BookSpec): BookSpec => ({ ...b, h: FORMAT.h, d: FORMAT.d, t: clamp(b.t, 0.036, 0.05) });

type Reading = { slug: string; step: number; pages: Page[] | null; narrow: boolean };

export default function TableApp() {
  const router = useRouter();
  const projects = useMemo(() => projectBooks().map(bound), []);
  const life = useMemo(() => lifeBooks().map(bound), []);
  const all = useMemo(() => [...projects, ...life], [projects, life]);
  const [narrow, setNarrow] = useState<boolean | null>(null);
  const layout = useMemo(() => (narrow === null ? null : layoutFor(projects, life, narrow)), [narrow, projects, life]);
  const hostRef = useRef<HTMLDivElement>(null);
  const nameRef = useRef<HTMLParagraphElement>(null);
  const homeRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const store = useRef<TableStore>({
    cam: { s: 0, goal: 0, v: 0, dragging: false, par: { x: 0, y: 0 }, look: 0, lookNow: 0, ready: false },
    hover: null,
    focus: null,
    tug: null,
    open: null,
    narrow: false,
    reduced: false,
  });
  const timers = useRef<number[]>([]);
  const [mode, setMode] = useState<"pending" | "3d" | "flat">("pending");
  const [ready, setReady] = useState(false);
  const [faces, setFaces] = useState<Faces | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [gate, setGate] = useState<{ mode: "scream" | "liminal"; room?: Room } | null>(null);
  const [visible, setVisible] = useState(true);
  const [vw, setVw] = useState({ w: 1440, h: 900 });
  const layoutRef = useRef(layout);
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    layoutRef.current = layout;
    if (!layout) return;
    const s = store.current;
    s.narrow = layout.narrow;
    s.cam.ready = false;
  }, [layout]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => {
      store.current.reduced = mq.matches;
      setNarrow(isNarrow());
      setVw({ w: window.innerWidth, h: window.innerHeight });
    };
    sync();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the mode needs the browser (WebGL probe)
    setMode(webglOk() ? "3d" : "flat");
    if (process.env.NODE_ENV !== "production") {
      store.current.titlePx = {};
      (window as unknown as { __table: TableStore }).__table = store.current;
    }
    loadFaces().then(setFaces);
    window.addEventListener("resize", sync);
    mq.addEventListener("change", sync);
    const vis = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", vis);
    const t = timers.current;
    return () => {
      window.removeEventListener("resize", sync);
      mq.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", vis);
      t.forEach((id) => window.clearTimeout(id));
    };
  }, []);

  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));

  const hover = useCallback((slug: string | null) => {
    store.current.hover = slug;
    const h = hostRef.current;
    if (!h) return;
    if (slug) h.dataset.hover = "";
    else delete h.dataset.hover;
  }, []);

  const reset = useCallback(() => {
    const c = store.current.cam;
    c.v = 0;
    c.look = 0;
    if (layoutRef.current) c.goal = layoutRef.current.s0;
  }, []);

  /** come to rest where a book is nearest: the stop closest to where the glide would end */
  const settle = useCallback((ahead = 0) => {
    const L = layoutRef.current;
    if (!L) return;
    const c = store.current.cam;
    const at = c.goal + ahead;
    let best = L.s0;
    for (const b of L.books) {
      const x = clamp(b.s - L.lead, L.s0, L.s1);
      if (Math.abs(x - at) < Math.abs(best - at)) best = x;
    }
    c.v = 0;
    c.goal = best;
  }, []);

  /** glide to the next (or previous) book's place */
  const step = useCallback((dir: 1 | -1) => {
    const L = layoutRef.current;
    if (!L) return;
    const c = store.current.cam;
    const stops = L.books.map((b) => b.s - L.lead);
    const next = dir > 0 ? stops.find((x) => x > c.goal + 0.05) : [...stops].reverse().find((x) => x < c.goal - 0.05);
    c.v = 0;
    c.goal = clamp(next ?? (dir > 0 ? L.s1 : L.s0), L.s0, L.s1);
  }, []);

  const openPages = useCallback(
    (spec: BookSpec, slug: string) => {
      if (spec.act.kind !== "read" || !faces) return;
      const s = store.current;
      paintProjectPages(spec.act.project, faces, all.indexOf(spec) + 1).then((pages) => {
        if (s.open?.slug !== slug) return;
        s.open.pages = pages;
        setReading((r) => (r && r.slug === slug ? { ...r, pages } : r));
      });
    },
    [all, faces],
  );

  const activate = useCallback(
    (slug: string) => {
      const s = store.current;
      if (s.open || gate) return;
      const spec = all.find((b) => b.slug === slug);
      if (!spec) return;
      hover(null);
      const act = spec.act;
      if (act.kind === "read") {
        s.cam.v = 0;
        s.open = { slug, phase: modeRef.current === "flat" ? "reading" : "opening", t0: performance.now(), step: 0, pages: null };
        setReading({ slug, step: 0, pages: null, narrow: s.narrow });
        openPages(spec, slug);
        return;
      }
      s.tug = { slug, t0: performance.now() };
      if (act.kind === "go") later(() => router.push(act.href), 380);
      else if (act.kind === "scream") later(() => setGate({ mode: "scream" }), 320);
      else {
        const room: Room = act.room ?? nextLevel();
        later(() => setGate({ mode: "liminal", room }), 320);
      }
    },
    [all, gate, router, hover, openPages],
  );

  const turn = useCallback((dir: 1 | -1) => {
    const o = store.current.open;
    if (!o || o.phase !== "reading" || !o.pages) return;
    const { max } = stepInfo(o.pages, store.current.narrow);
    const next = clamp(o.step + dir, 0, max);
    if (next === o.step) return;
    o.step = next;
    setReading((r) => (r ? { ...r, step: next } : r));
  }, []);

  const closed = useCallback(() => {
    const slug = store.current.open?.slug;
    store.current.open = null;
    setReading(null);
    if (slug) listRef.current?.querySelector<HTMLButtonElement>(`[data-slug="${slug}"]`)?.focus({ preventScroll: true });
  }, []);

  const close = useCallback(() => {
    const o = store.current.open;
    if (!o || o.phase === "closing") return;
    if (modeRef.current === "flat") return closed();
    o.phase = "closing";
    o.t0 = performance.now();
  }, [closed]);

  const events = useMemo<TableEvents>(() => ({ hover, activate, turn, close, closed }), [hover, activate, turn, close, closed]);
  const onReady = useCallback(() => setReady(true), []);

  // keys: turn and tilt the view, or read the open book
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (gate || e.metaKey || e.ctrlKey || e.altKey) return;
      const s = store.current;
      if (s.open) {
        if (e.key === "Escape") close();
        else if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") turn(1);
        else if (e.key === "ArrowLeft" || e.key === "PageUp") turn(-1);
        else return;
        e.preventDefault();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (target?.tagName === "BUTTON" && (e.key === " " || e.key === "Enter")) return;
      if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "PageDown") step(1);
      else if (e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "PageUp") step(-1);
      else if (e.key === "Home") reset();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gate, close, turn, reset, step]);

  // pointer: lean toward it; the wheel and a drag up or down travel, a drag sideways turns the head
  useEffect(() => {
    const el = hostRef.current;
    if (!el || mode !== "3d") return;
    const pts = new Map<number, { x: number; y: number }>();
    let lastT = 0;
    let lastWheelTurn = 0;
    let moved = 0;
    let rest = 0;
    const ndc = (x: number, y: number) => {
      const r = el.getBoundingClientRect();
      return { nx: ((x - r.left) / r.width) * 2 - 1, ny: -(((y - r.top) / r.height) * 2 - 1) };
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const s = store.current;
      if (s.open) {
        const now = performance.now();
        if (Math.abs(e.deltaY) + Math.abs(e.deltaX) > 12 && now - lastWheelTurn > 450) {
          lastWheelTurn = now;
          turn(e.deltaY + e.deltaX > 0 ? 1 : -1);
        }
        return;
      }
      const k = e.deltaMode === 1 ? 16 : 1;
      s.cam.v = 0;
      s.cam.goal += clamp((e.deltaY + e.deltaX) * k, -160, 160) * 0.0032;
      window.clearTimeout(rest);
      rest = window.setTimeout(() => settle(), 260);
    };
    const onDown = (e: PointerEvent) => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = 0;
      lastT = performance.now();
    };
    const onMove = (e: PointerEvent) => {
      const s = store.current;
      const c = s.cam;
      if (e.pointerType === "mouse") {
        const p = ndc(e.clientX, e.clientY);
        c.par.x = clamp(p.nx, -1, 1);
        c.par.y = clamp(p.ny, -1, 1);
      }
      const p = pts.get(e.pointerId);
      if (!p || s.open) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      moved += Math.abs(dx) + Math.abs(dy);
      if (moved < 5) return;
      c.dragging = true;
      el.dataset.drag = "";
      const now = performance.now();
      const dt = Math.max(8, now - lastT) / 1000;
      lastT = now;
      // pulling the picture down brings the books toward you
      const ds = dy * (3.2 / Math.max(400, el.clientHeight));
      c.goal += ds;
      c.v = ds / dt;
      c.look = clamp(c.look + dx * (1.1 / Math.max(500, el.clientWidth)), -LOOK_MAX, LOOK_MAX);
    };
    const onUp = (e: PointerEvent) => {
      pts.delete(e.pointerId);
      const c = store.current.cam;
      if (performance.now() - lastT > 90) c.v = 0;
      c.v = clamp(c.v, -3, 3);
      const was = c.dragging;
      c.dragging = false;
      delete el.dataset.drag;
      if (was) settle(c.v / 3);
    };
    const onLeave = () => {
      const c = store.current.cam;
      c.par.x = c.par.y = 0;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", onDown);
    el.addEventListener("pointerleave", onLeave);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onDown);
      el.removeEventListener("pointerleave", onLeave);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      window.clearTimeout(rest);
    };
  }, [mode, turn, settle]);

  // the group's name, and the way back: follow the eye along the path
  useEffect(() => {
    if (mode !== "3d") return;
    let id = 0;
    let shown = "";
    let away = false;
    const tick = () => {
      id = requestAnimationFrame(tick);
      const L = layoutRef.current;
      const n = nameRef.current;
      if (!L || !n) return;
      const s = store.current.cam.s;
      const name = s < L.sGroup ? "Projects" : "Beyond the Lab";
      if (name !== shown) {
        shown = name;
        n.dataset.fade = "";
        window.setTimeout(() => {
          n.textContent = name;
          delete n.dataset.fade;
        }, store.current.reduced ? 0 : 450);
      }
      const far = s > L.s0 + 0.4;
      if (far !== away && homeRef.current) {
        away = far;
        if (far) homeRef.current.dataset.on = "";
        else delete homeRef.current.dataset.on;
      }
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [mode]);

  const focusBook = (slug: string | null) => {
    const s = store.current;
    s.focus = slug;
    if (!slug || s.open) return;
    const L = layoutRef.current;
    const at = L?.books.find((b) => b.spec.slug === slug);
    if (!L || !at) return;
    s.cam.v = 0;
    s.cam.goal = clamp(at.s - L.lead, L.s0, L.s1);
  };

  const open = reading ? all.find((b) => b.slug === reading.slug) : null;
  const visiblePages = (() => {
    if (!reading?.pages) return [];
    const p = reading.pages;
    if (reading.narrow) return [p[reading.step]].filter(Boolean);
    const k = reading.step;
    return [k > 0 ? p[2 * k - 1] : null, p[2 * k] ?? null].filter(Boolean) as Page[];
  })();
  const limits = reading?.pages ? stepInfo(reading.pages, reading.narrow) : null;
  const box = open ? readBox(open.h, open.d, vw.w / Math.max(1, vw.h), !!reading?.narrow) : null;
  const flat = mode === "flat";

  const controls = reading && open && (
    <nav
      className="tbl-read"
      aria-label={`${open.title}, open`}
      style={box && !flat ? { top: `calc(${(box.bottom * 100).toFixed(2)}% + 0.9rem)`, left: `${(box.left * 100).toFixed(2)}%`, right: `${((1 - box.right) * 100).toFixed(2)}%` } : undefined}
    >
      <button type="button" className="tbl-read-btn" onClick={() => turn(-1)} disabled={!reading.pages || !reading.step}>
        Previous page
      </button>
      <button type="button" className="tbl-read-btn" onClick={close}>
        Close
      </button>
      <button type="button" className="tbl-read-btn" onClick={() => turn(1)} disabled={!limits || reading.step >= limits.max}>
        Next page
      </button>
    </nav>
  );

  return (
    <main className="tbl-page" data-reading={reading ? "" : undefined} data-mode={mode}>
      <h1 className="tbl-sr">Library</h1>
      <div ref={hostRef} className="tbl-host" data-ready={ready ? "" : undefined} data-reading={reading ? "" : undefined}>
        {flat && (
          <picture>
            <source media="(max-width: 719px)" srcSet="/images/library/table-narrow.webp" />
            <img className="tbl-still" src="/images/library/table-wide.webp" alt="" width={1600} height={1000} decoding="async" />
          </picture>
        )}
        {mode === "3d" && faces && layout && (
          <div className="tbl-canvas" aria-hidden="true">
            <TableScene key={layout.narrow ? "n" : "w"} layout={layout} faces={faces} store={store} events={events} onReady={onReady} live={visible && !gate} />
          </div>
        )}
        {flat && reading && (
          <div className="tbl-flat" onClick={(e) => e.target === e.currentTarget && closed()}>
            <div className="tbl-flat-spread">
              {visiblePages.map((p, i) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img key={i} src={p.canvas.toDataURL("image/webp", 0.9)} alt="" className="tbl-flat-page" />
              ))}
            </div>
            {controls}
          </div>
        )}
      </div>

      {/* the books: for the keyboard and screen readers, and, without WebGL, the page itself */}
      <div className={flat ? "tbl-list" : "tbl-sr"}>
        {[
          { name: "Projects", list: projects },
          { name: "Beyond the Lab", list: life },
        ].map((g) => (
          <section key={g.name} aria-label={g.name}>
            {flat && <h2 className="tbl-list-name">{g.name}</h2>}
            <ul ref={g.name === "Projects" ? listRef : undefined}>
              {g.list.map((b) => (
                <li key={b.slug}>
                  <button type="button" data-slug={b.slug} onFocus={() => focusBook(b.slug)} onBlur={() => focusBook(null)} onClick={() => activate(b.slug)}>
                    {b.title}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>

      {!flat && controls}
      {reading && open && (
        <div className="tbl-sr" aria-live="polite">
          {visiblePages.map((p) => p.text).join("\n\n")}
        </div>
      )}

      {mode === "3d" && (
        <>
          <p ref={nameRef} className="tbl-name" aria-hidden="true" data-hidden={reading ? "" : undefined}>
            Projects
          </p>
          <button ref={homeRef} type="button" className="tbl-reset" onClick={reset} hidden={!!reading}>
            Back to the start
          </button>
        </>
      )}
      <Grain />

      {gate && (
        <ScreamGate
          mode={gate.mode}
          room={gate.room}
          onClose={() => {
            setGate(null);
            store.current.tug = null;
          }}
        />
      )}
    </main>
  );
}
