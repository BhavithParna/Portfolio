"use client";

import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import ScreamGate, { nextLevel } from "@/components/ScreamGate";
import type { Room } from "@/components/LiminalSpace";
import { stepInfo, type LibEvents } from "./book3d";
import { INK, lifeBooks, projectBooks, type BookSpec } from "./books";
import type { Faces } from "./paint";
import { paintProjectPages, type Page } from "./pages";
import { CASE, type Layout } from "./shelf";
import type { VoidStore } from "./VoidScene";

/*
  /library: the owner's books on one bookcase in the dark (VoidScene.tsx).

  A book slides out under the pointer (or keyboard focus). A project book comes off the shelf and
  opens in front of you: Previous / Close / Next under it, the arrow keys, or a click on the
  right or left page turn it; Esc or a click anywhere else puts it back. The other books keep the
  old Library's tricks (components/ScreamGate.tsx): Luca opens his page, Horror plays the scare,
  BrainEngine opens the Neon Maze, the rest drop you in a level of the Backrooms and bring you back.

  Phones get a tall narrow case and scroll down it (drag or wheel). Keyboard: every book is a
  button in a visually hidden list, in shelf order. Reduced motion cuts every move. Without WebGL
  the same books stand on a plain shelf in HTML and open as flat pages.
*/

const VoidScene = dynamic(() => import("./VoidScene"), { ssr: false, loading: () => null });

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
      document.fonts.load(`italic 400 48px ${display}`, "Library"),
      document.fonts.load(`400 36px ${body}`, "Library"),
      document.fonts.load(`italic 400 36px ${body}`, "Library"),
    ]).catch(() => null),
    new Promise((r) => setTimeout(r, 3000)),
  ]);
  return { display, body };
}

const isNarrow = () => window.innerWidth < 720 || window.innerWidth / window.innerHeight < 0.8;
const rgb = (c: [number, number, number]) => `rgb(${c[0]},${c[1]},${c[2]})`;

type Reading = { slug: string; step: number; pages: Page[] | null; narrow: boolean; closing?: boolean };

export default function VoidApp() {
  const router = useRouter();
  const projects = useMemo(() => projectBooks(), []);
  const life = useMemo(() => lifeBooks(), []);
  const all = useMemo(() => [...projects, ...life], [projects, life]);
  const hostRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const store = useRef<VoidStore>({
    hover: null,
    focus: null,
    tug: null,
    open: null,
    narrow: false,
    reduced: false,
    view: { y: 10, ty: 10, min: 0, max: 10, perPx: 0.001, lx: 0, ly: 0, tlx: 0, tly: 0 },
  });
  const layoutRef = useRef<Layout | null>(null);
  const timers = useRef<number[]>([]);
  const [mode, setMode] = useState<"pending" | "3d" | "flat">("pending");
  const [narrow, setNarrow] = useState(false);
  const [ready, setReady] = useState(false);
  const [faces, setFaces] = useState<Faces | null>(null);
  const [reading, setReading] = useState<Reading | null>(null);
  const [gate, setGate] = useState<{ mode: "scream" | "liminal"; room?: Room } | null>(null);
  const [visible, setVisible] = useState(true);
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const shape = () => {
      const s = store.current;
      s.narrow = isNarrow();
      s.reduced = mq.matches;
      setNarrow(s.narrow);
    };
    shape();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the mode needs the browser (WebGL probe)
    setMode(webglOk() ? "3d" : "flat");
    if (process.env.NODE_ENV !== "production") (window as unknown as { __lib: VoidStore }).__lib = store.current;
    loadFaces().then(setFaces);
    window.addEventListener("resize", shape);
    mq.addEventListener("change", shape);
    const vis = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", vis);
    const t = timers.current;
    return () => {
      window.removeEventListener("resize", shape);
      mq.removeEventListener("change", shape);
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

  const openPages = useCallback(
    (spec: BookSpec, o: { slug: string; pages: Page[] | null }) => {
      if (spec.act.kind !== "read" || !faces) return;
      paintProjectPages(spec.act.project, faces, all.indexOf(spec) + 1).then((pages) => {
        if (store.current.open !== o) return;
        o.pages = pages;
        setReading((r) => (r && r.slug === spec.slug ? { ...r, pages } : r));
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
      s.hover = null;
      if (hostRef.current) delete hostRef.current.dataset.hover;
      const act = spec.act;
      if (act.kind === "read") {
        const flat = modeRef.current === "flat";
        const o = { slug, phase: flat ? ("reading" as const) : ("opening" as const), t0: performance.now(), step: 0, pages: null as Page[] | null };
        s.open = o;
        setReading({ slug, step: 0, pages: null, narrow: s.narrow });
        openPages(spec, o);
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
    [all, gate, router, openPages],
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
    if (slug) document.querySelector<HTMLButtonElement>(`[data-book="${slug}"]`)?.focus({ preventScroll: true });
  }, []);

  const close = useCallback(() => {
    const o = store.current.open;
    if (!o || o.phase === "closing") return;
    if (modeRef.current === "flat") return closed();
    o.phase = "closing";
    o.t0 = performance.now();
    setReading((r) => (r ? { ...r, closing: true } : r));
  }, [closed]);

  const events = useMemo<LibEvents>(() => ({ hover, activate, turn, close, closed }), [hover, activate, turn, close, closed]);
  const onReady = useCallback(() => setReady(true), []);
  const onLayout = useCallback((l: Layout) => {
    layoutRef.current = l;
    // start at the top of the case
    const v = store.current.view;
    v.ty = v.y = 99;
  }, []);

  // keys: read the open book
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (gate || e.metaKey || e.ctrlKey || e.altKey) return;
      if (!store.current.open) return;
      if (e.key === "Escape") close();
      else if (e.key === "ArrowRight" || e.key === "PageDown") turn(1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") turn(-1);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [gate, close, turn]);

  // the pointer: the view leans after it; on phones a drag or the wheel scrolls down the case
  useEffect(() => {
    const el = hostRef.current;
    if (!el || mode !== "3d") return;
    let drag: { id: number; y: number } | null = null;
    let lastWheelTurn = 0;
    const onWheel = (e: WheelEvent) => {
      const s = store.current;
      if (s.open) {
        e.preventDefault();
        const now = performance.now();
        if (Math.abs(e.deltaY) + Math.abs(e.deltaX) > 12 && now - lastWheelTurn > 450) {
          lastWheelTurn = now;
          turn(e.deltaY + e.deltaX > 0 ? 1 : -1);
        }
        return;
      }
      const v = s.view;
      if (v.max - v.min < 1e-3) return;
      e.preventDefault();
      const k = e.deltaMode === 1 ? 16 : 1;
      v.ty = clamp(v.ty - e.deltaY * k * v.perPx, v.min, v.max);
    };
    const onLean = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      const v = store.current.view;
      v.tlx = clamp((e.clientX / window.innerWidth) * 2 - 1, -1, 1);
      v.tly = clamp((e.clientY / window.innerHeight) * 2 - 1, -1, 1);
    };
    const onDown = (e: PointerEvent) => {
      drag = { id: e.pointerId, y: e.clientY };
    };
    const onMove = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const s = store.current;
      const dy = e.clientY - drag.y;
      drag.y = e.clientY;
      if (s.open) return;
      const v = s.view;
      if (v.max - v.min < 1e-3) return;
      el.dataset.drag = "";
      v.ty = clamp(v.ty + dy * v.perPx, v.min, v.max);
    };
    const onUp = (e: PointerEvent) => {
      if (drag?.id === e.pointerId) drag = null;
      delete el.dataset.drag;
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onLean);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onLean);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, [mode, turn]);

  const focusBook = (slug: string | null) => {
    const s = store.current;
    s.focus = slug;
    if (!slug || s.open) return;
    const b = layoutRef.current?.books.find((q) => q.spec.slug === slug);
    if (b && s.narrow) s.view.ty = clamp(b.y + CASE.clear * 0.45, s.view.min, s.view.max);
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
    <main className="lv-page">
      <h1 className="lib-sr">Library</h1>
      <div ref={hostRef} className="lv-host" data-ready={ready ? "" : undefined} data-reading={reading ? "" : undefined} data-narrow={narrow ? "" : undefined}>
        {mode === "3d" && faces && (
          <div className="lv-canvas" aria-hidden="true">
            <VoidScene
              key={narrow ? "narrow" : "wide"}
              projects={projects}
              life={life}
              faces={faces}
              store={store}
              events={events}
              narrow={narrow}
              onReady={onReady}
              onLayout={onLayout}
              live={visible && !gate}
            />
          </div>
        )}

        {mode === "flat" && (
          <div className="lv-flatcase" data-dim={reading ? "" : undefined}>
            {[projects, life].map((group, gi) => (
              <div key={gi} className="lv-flatshelf" role="group" aria-label={gi ? "Beyond the lab" : "Projects"}>
                {group.filter((b) => !b.flat).map((b) => (
                  <FlatSpine key={b.slug} b={b} onOpen={() => activate(b.slug)} />
                ))}
                {group.some((b) => b.flat) && (
                  <div className="lv-flatpile">
                    {group.filter((b) => b.flat).reverse().map((b) => (
                      <FlatSpine key={b.slug} b={b} lying onOpen={() => activate(b.slug)} />
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
        {mode === "flat" && reading && (
          <div className="lv-flatread" onClick={(e) => e.target === e.currentTarget && closed()}>
            {visiblePages.map((p, i) => (
              // eslint-disable-next-line @next/next/no-img-element
              <img key={i} src={p.canvas.toDataURL("image/webp", 0.9)} alt="" className="lv-flatpage" />
            ))}
          </div>
        )}
      </div>

      {mode === "3d" && (
        <ul ref={listRef} className="lib-sr" aria-label="Books">
          {all.map((b: BookSpec) => (
            <li key={b.slug}>
              <button type="button" data-book={b.slug} onFocus={(e) => {
                  // a keyboard focus slides the book out; focus handed back after a click does not
                  if (e.currentTarget.matches(":focus-visible")) focusBook(b.slug);
                }}
                onBlur={() => focusBook(null)} onClick={() => activate(b.slug)}>
                {b.title}
              </button>
            </li>
          ))}
        </ul>
      )}

      {reading && open && (
        <div className="lv-controls" role="region" aria-label={`${open.title}, open`} data-on={!reading.closing ? "" : undefined}>
          <div className="lib-sr" aria-live="polite">
            {visiblePages.map((p) => p.text).join("\n\n")}
          </div>
          <button type="button" onClick={() => turn(-1)} disabled={!reading.step}>
            Previous
          </button>
          <button type="button" onClick={close}>
            Close
          </button>
          <button type="button" onClick={() => turn(1)} disabled={!limits || reading.step >= limits.max}>
            Next
          </button>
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

/** No WebGL: a book as a plain cloth spine, its title running up it (or along it, lying flat). */
function FlatSpine({ b, lying, onOpen }: { b: BookSpec; lying?: boolean; onOpen: () => void }) {
  const style = {
    "--cloth": rgb(b.cloth),
    "--ink": rgb(INK[b.titleInk ?? b.ink]),
    "--band": b.band ? rgb(b.band) : "transparent",
    "--t": (b.t / 0.044).toFixed(3),
    "--h": (b.h / 0.25).toFixed(3),
  } as CSSProperties;
  return (
    <button type="button" className="lv-spine" data-book={b.slug} data-lying={lying ? "" : undefined} style={style} onClick={onOpen}>
      <span>{b.title}</span>
    </button>
  );
}
