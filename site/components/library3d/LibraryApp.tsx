"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import ScreamGate, { nextLevel } from "@/components/ScreamGate";
import type { Room } from "@/components/LiminalSpace";
import { lifeBooks, projectBooks, type BookSpec } from "./books";
import type { Faces } from "./paint";
import { paintProjectPages, type Page } from "./pages";
import { stepInfo, type LibEvents, type LibStore } from "./Scene";
import { buildStaged, CASE, caseX, type Variant } from "./wall";

/*
  /library?v=wall (and the staged ?v=a, ?v=b): the earlier wall of bookcases you walk along; plain
  /library is now VoidApp.tsx. Drag, scroll or use the arrow keys to move along
  the shelves (pinch, ctrl + scroll, or up / down to step closer). A book that does something
  slides out under the pointer.

  A project book comes off the shelf, opens in front of you, and you read the project inside:
  click the right-hand page (or press the right arrow) to turn on, the left one to turn back, and
  Esc or a click anywhere else puts it back. The life books keep the old Library's tricks
  (components/ScreamGate.tsx): Luca opens his page, Horror plays the scare, BrainEngine opens the
  Neon Maze, and the rest drop you in a level of the Backrooms and bring you back.

  Keyboard: every book is a button in a visually hidden list, in shelf order. Focusing one walks
  the view to it and slides it out; Enter takes it. Reduced motion keeps the wall but cuts every
  move. Without WebGL a still of the wall stands in and the books open as flat pages.
*/

const LibraryScene = dynamic(() => import("./Scene"), { ssr: false, loading: () => null });

const X_MIN = caseX(0) - 0.2;
const X_MAX = caseX(CASE.count - 1) + 0.2;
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
      document.fonts.load(`italic 400 48px ${display}`, "Library"),
      document.fonts.load(`400 36px ${body}`, "Library"),
      document.fonts.load(`italic 400 36px ${body}`, "Library"),
    ]).catch(() => null),
    new Promise((r) => setTimeout(r, 3000)),
  ]);
  return { display, body };
}

type Reading = { slug: string; step: number; pages: Page[] | null; narrow: boolean };

export default function LibraryApp({ variant }: { variant?: Variant } = {}) {
  const router = useRouter();
  const projects = useMemo(() => projectBooks(), []);
  const life = useMemo(() => lifeBooks(), []);
  const all = useMemo(() => [...projects, ...life], [projects, life]);
  const hostRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const store = useRef<LibStore>({
    cam: { x: 0.1, y: 1.2, dist: 2.35, tx: 0.1, ty: 1.2, tdist: 2.35 },
    hover: null,
    focus: null,
    tug: null,
    open: null,
    narrow: false,
    reduced: false,
  });
  const where = useRef(new Map<string, { x: number; y: number }>());
  const timers = useRef<number[]>([]);
  const [mode, setMode] = useState<"pending" | "3d" | "flat">("pending");
  const [ready, setReady] = useState(false);
  const [faces, setFaces] = useState<Faces | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [gate, setGate] = useState<{ mode: "scream" | "liminal"; room?: Room } | null>(null);
  const [visible, setVisible] = useState(true);
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  // pick the mode, the screen shape, the type
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const narrow = () => {
      const s = store.current;
      s.narrow = window.innerWidth < 720 || window.innerWidth / window.innerHeight < 0.8;
      s.reduced = mq.matches;
    };
    narrow();
    const s = store.current;
    if (variant) {
      // staged: start on the lit run at reading distance; the scene keeps the view on the cases
      const st = buildStaged(variant, projectBooks(), lifeBooks());
      s.bounds = st.bounds;
      const xs = st.books.slice(0, projectBooks().length).map((b) => b.x);
      const mid = (Math.min(...xs) + Math.max(...xs)) / 2;
      const d = variant === "a" ? (s.narrow ? 1.4 : 1.5) : s.narrow ? 1.4 : 1.6;
      // aim the view a little above the middle of what should be framed
      const y = variant === "a" ? 1.86 : 1.62;
      s.cam = { x: mid, y, dist: d, tx: mid, ty: y, tdist: d };
      s.cam.x = s.cam.tx;
    } else if (s.narrow) {
      s.cam.tdist = s.cam.dist = 1.8;
      s.cam.tx = s.cam.x = -0.1;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the mode needs the browser (WebGL probe)
    setMode(webglOk() ? "3d" : "flat");
    // dev only: lets the screenshot scripts drive the view
    if (process.env.NODE_ENV !== "production") (window as unknown as { __lib: LibStore }).__lib = s;
    loadFaces().then(setFaces);
    window.addEventListener("resize", narrow);
    mq.addEventListener("change", narrow);
    const vis = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", vis);
    const t = timers.current;
    return () => {
      window.removeEventListener("resize", narrow);
      mq.removeEventListener("change", narrow);
      document.removeEventListener("visibilitychange", vis);
      t.forEach((id) => window.clearTimeout(id));
    };
  }, [variant]);

  const later = (fn: () => void, ms: number) => timers.current.push(window.setTimeout(fn, ms));

  const hover = useCallback((slug: string | null) => {
    store.current.hover = slug;
    const h = hostRef.current;
    if (!h) return;
    if (slug) h.dataset.hover = "";
    else delete h.dataset.hover;
  }, []);

  const activate = useCallback(
    (slug: string) => {
      const s = store.current;
      if (s.open || gate) return;
      const spec = all.find((b) => b.slug === slug);
      if (!spec) return;
      s.hover = null;
      const act = spec.act;
      if (act.kind === "read") {
        const at = where.current.get(slug);
        if (at) {
          s.cam.tx = clamp(at.x, X_MIN, X_MAX);
        }
        s.open = { slug, phase: "opening", t0: performance.now(), step: 0, pages: null };
        setReading({ slug, step: 0, pages: null, narrow: s.narrow });
        if (faces) {
          paintProjectPages(act.project, faces, all.indexOf(spec) + 1).then((pages) => {
            if (s.open?.slug !== slug) return;
            s.open.pages = pages;
            setReading((r) => (r && r.slug === slug ? { ...r, pages } : r));
          });
        }
        return;
      }
      // the life books: a tug off the shelf, then the old trick
      s.tug = { slug, t0: performance.now() };
      if (act.kind === "go") later(() => router.push(act.href), 380);
      else if (act.kind === "scream") later(() => setGate({ mode: "scream" }), 320);
      else {
        const room: Room = act.room ?? nextLevel();
        later(() => setGate({ mode: "liminal", room }), 320);
      }
    },
    [all, faces, gate, router],
  );

  const turn = useCallback((dir: 1 | -1) => {
    const o = store.current.open;
    if (!o || o.phase !== "reading" || !o.pages) return;
    const { max } = stepInfo(o.pages.length, store.current.narrow);
    const next = clamp(o.step + dir, 0, max);
    if (next === o.step) return;
    o.step = next;
    setReading((r) => (r ? { ...r, step: next } : r));
  }, []);

  const closed = useCallback(() => {
    const slug = store.current.open?.slug;
    store.current.open = null;
    setReading(null);
    // back to the book's place in the list
    if (slug) listRef.current?.querySelector<HTMLButtonElement>(`[data-slug="${slug}"]`)?.focus({ preventScroll: true });
  }, []);

  const close = useCallback(() => {
    const o = store.current.open;
    if (!o || o.phase === "closing") return;
    if (modeRef.current === "flat") return closed();
    o.phase = "closing";
    o.t0 = performance.now();
  }, [closed]);

  const events = useMemo<LibEvents>(() => ({ hover, activate, turn, close, closed }), [hover, activate, turn, close, closed]);
  const onReady = useCallback(() => setReady(true), []);
  const onLayout = useCallback((books: { slug: string; x: number; y: number }[]) => {
    where.current = new Map(books.map((b) => [b.slug, { x: b.x, y: b.y }]));
  }, []);

  // keys: walk the wall, or read the open book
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
      const c = s.cam;
      if (e.key === "ArrowRight") c.tx = clamp(c.tx + 0.35, X_MIN, X_MAX);
      else if (e.key === "ArrowLeft") c.tx = clamp(c.tx - 0.35, X_MIN, X_MAX);
      else if (e.key === "ArrowUp" || e.key === "+" || e.key === "=") c.tdist = clamp(c.tdist - 0.3, 0.75, 3.2);
      else if (e.key === "ArrowDown" || e.key === "-") c.tdist = clamp(c.tdist + 0.3, 0.75, 3.2);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gate, close, turn]);

  // pointer and wheel: walk along the wall, step closer, look up and down
  useEffect(() => {
    const el = hostRef.current;
    if (!el || mode !== "3d") return;
    const pts = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    let lastWheelTurn = 0;
    const perPx = () => {
      const c = store.current.cam;
      return (2 * c.dist * Math.tan((20 * Math.PI) / 180)) / Math.max(1, el.clientHeight);
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const s = store.current;
      const c = s.cam;
      if (s.open) {
        const now = performance.now();
        if (Math.abs(e.deltaY) + Math.abs(e.deltaX) > 12 && now - lastWheelTurn > 450) {
          lastWheelTurn = now;
          turn(e.deltaY + e.deltaX > 0 ? 1 : -1);
        }
        return;
      }
      if (e.ctrlKey) {
        c.tdist = clamp(c.tdist * Math.exp(e.deltaY * 0.01), 0.75, 3.2);
        return;
      }
      const k = e.deltaMode === 1 ? 16 : 1;
      c.tx = clamp(c.tx + (e.deltaY + e.deltaX) * k * 0.0014, X_MIN, X_MAX);
    };
    const onDown = (e: PointerEvent) => {
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        pinch = Math.hypot(a.x - b.x, a.y - b.y);
      }
    };
    const onMove = (e: PointerEvent) => {
      const p = pts.get(e.pointerId);
      if (!p) return;
      const s = store.current;
      const c = s.cam;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (s.open) return;
      if (pts.size === 2) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (pinch) c.tdist = clamp(c.tdist * (pinch / d), 0.75, 3.2);
        pinch = d;
        return;
      }
      el.dataset.drag = "";
      const k = perPx();
      c.tx = clamp(c.tx - dx * k, X_MIN, X_MAX);
      c.ty = clamp(c.ty + dy * k, 0.55, 1.8);
    };
    const onUp = (e: PointerEvent) => {
      pts.delete(e.pointerId);
      if (pts.size < 2) pinch = 0;
      delete el.dataset.drag;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [mode, turn]);

  const focusBook = (slug: string | null) => {
    const s = store.current;
    s.focus = slug;
    if (!slug || s.open) return;
    const at = where.current.get(slug);
    if (at) {
      s.cam.tx = clamp(at.x, X_MIN, X_MAX);
      s.cam.ty = clamp(at.y + 0.08, 0.55, 1.8);
      s.cam.tdist = Math.min(s.cam.tdist, s.narrow ? 1.2 : 1.6);
    }
  };

  const open = reading ? all.find((b) => b.slug === reading.slug) : null;
  const visiblePages = (() => {
    if (!reading?.pages) return [];
    const p = reading.pages;
    if (reading.narrow) return [p[reading.step]].filter(Boolean);
    const k = reading.step;
    return [k > 0 ? p[2 * k - 1] : null, p[2 * k] ?? null].filter(Boolean) as Page[];
  })();
  const limits = reading?.pages ? stepInfo(reading.pages.length, reading.narrow) : null;

  return (
    <main className="lib-page">
      <h1 className="lib-sr">Library</h1>
      <div ref={hostRef} className="lib-host" data-ready={ready ? "" : undefined} data-reading={reading ? "" : undefined}>
        {!variant && (
          <picture>
            <source media="(max-width: 719px)" srcSet="/models/library/wall-narrow.webp" />
            <img className="lib-still" src="/models/library/wall-wide.webp" alt="" width={2400} height={1500} decoding="async" />
          </picture>
        )}
        {mode === "3d" && faces && (
          <div className="lib-canvas" aria-hidden="true">
            <LibraryScene
              projects={projects}
              life={life}
              faces={faces}
              store={store}
              events={events}
              onReady={onReady}
              onLayout={onLayout}
              live={visible && !gate}
              variant={variant}
              titleRef={titleRef}
            />
          </div>
        )}
        {variant && <div ref={titleRef} className="lib-title" aria-hidden="true" />}
        {mode === "flat" && reading && (
          <div className="lib-flat" onClick={(e) => e.target === e.currentTarget && closed()}>
            {visiblePages.map((p, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={p.canvas.toDataURL("image/webp", 0.9)} alt="" className="lib-flat-page" />
            ))}
          </div>
        )}
      </div>

      {/* the books, for the keyboard and screen readers, in shelf order */}
      <ul ref={listRef} className="lib-sr" aria-label="Books on the shelves">
        {all.map((b: BookSpec) => (
          <li key={b.slug}>
            <button
              type="button"
              data-slug={b.slug}
              onFocus={() => focusBook(b.slug)}
              onBlur={() => focusBook(null)}
              onClick={() => {
                if (mode === "flat" && b.act.kind === "read") {
                  // no WebGL: the same printed pages, flat on the page
                  const o = { slug: b.slug, phase: "reading" as const, t0: 0, step: 0, pages: null as Page[] | null };
                  store.current.open = o;
                  setReading({ slug: b.slug, step: 0, pages: null, narrow: store.current.narrow });
                  if (faces)
                    paintProjectPages(b.act.project, faces, all.indexOf(b) + 1).then((pages) => {
                      o.pages = pages;
                      setReading((r) => (r && r.slug === b.slug ? { ...r, pages } : r));
                    });
                  return;
                }
                activate(b.slug);
              }}
            >
              {b.title}
            </button>
          </li>
        ))}
      </ul>

      {reading && open && (
        <div className="lib-sr" role="region" aria-label={`${open.title}, open`}>
          <div aria-live="polite">{visiblePages.map((p) => p.text).join("\n\n")}</div>
          <button type="button" onClick={() => turn(-1)} disabled={!reading.step}>Previous page</button>
          <button type="button" onClick={() => turn(1)} disabled={!limits || reading.step >= limits.max}>Next page</button>
          <button type="button" onClick={close}>Put the book back</button>
        </div>
      )}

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
