"use client";

import { useRef } from "react";
import Image from "next/image";
import Link from "next/link";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { SplitText } from "gsap/SplitText";
import { useGSAP } from "@gsap/react";
import { Echo } from "@/components/edition/Echo";
import { scrollToTarget } from "@/components/edition/lenis";
import { Smear, type SmearHandle } from "./Smear";
import { Objects, type ObjectsHandle } from "./Objects";
import { FIELDS, phaseAt, phaseLocal, rangeStep, openAmount, type PhaseId } from "./aboutPhases";
import "./about.css";

gsap.registerPlugin(ScrollTrigger, SplitText, useGSAP);

/*
  About: "Doesn't sit still". One tall section, one sticky stage.

  Scroll is the clock (aboutPhases.ts turns progress into a phase and a step).
  Continuous things are scrubbed every update: the portrait opening from a
  slit and settling from a zoom, then shrinking away and closing as the range
  phase begins, the smear, and the 3D objects (Objects owns their whole
  choreography from the progress it is given). Discrete things (which line is
  in the slot, which word is in the roll, heading and Library line) are a
  pure function of (phase, step) and play by time when that changes, killing
  whatever was in flight, so a jump lands on the right state.

  Base CSS is the reduced-motion / no-JS page: a plain stacked column with the
  fields as one sentence and a still picture of the objects. The stage needs
  the .ab-live class, which the script sets only under
  prefers-reduced-motion: no-preference.
*/

type Key = "none" | "who" | "field" | "roll" | "once";
const KEYS: Exclude<Key, "none">[] = ["who", "field", "roll", "once"];

function slotKey(phase: PhaseId, step: number): Key {
  switch (phase) {
    case "who":
      return "who";
    case "range":
      return step < 0 ? "field" : "roll";
    // the fact phase keeps the at-once line: the cluster holds with it until the hand-off
    case "atOnce":
    case "fact":
      return "once";
    default:
      return "none";
  }
}

/** the last share of the who phase, over which the portrait shrinks away and
    closes, so it is gone before the range phase's first object shows */
const AWAY = 0.25;

const RESTORE_KEY = "about:scrollY";
/** the reload restore below runs only on the document's first mount of the stage */
let firstMount = true;

const IN = { duration: 0.9, ease: "power4.out", stagger: 0.08 };
const OUT = { duration: 0.45, ease: "power2.in", stagger: 0.04 };

/** offset of el inside an ancestor, ignoring transforms */
function offsetIn(el: HTMLElement, ancestor: HTMLElement) {
  let x = 0;
  let y = 0;
  let n: HTMLElement | null = el;
  while (n && n !== ancestor) {
    x += n.offsetLeft;
    y += n.offsetTop;
    n = n.offsetParent as HTMLElement | null;
  }
  return { x, y };
}

export default function About() {
  const root = useRef<HTMLElement>(null);
  const smear = useRef<SmearHandle>(null);
  const objects = useRef<ObjectsHandle>(null);

  useGSAP(
    () => {
      const el = root.current;
      if (!el) return;
      const mm = gsap.matchMedia();

      mm.add(
        {
          motion: "(prefers-reduced-motion: no-preference)",
          fine: "(hover: hover) and (pointer: fine)",
        },
        (ctx) => {
          const { motion, fine } = ctx.conditions ?? {};
          if (!motion) return;
          // the section grows from its still height to the stage's; keep the
          // window's scroll position as it is (a reload restores it before this
          // runs), instead of letting scroll anchoring chase whatever was in view
          const html = document.documentElement;
          const anchor = html.style.overflowAnchor;
          html.style.overflowAnchor = "none";
          el.classList.add("ab-live");
          void el.offsetHeight;
          const unpin = requestAnimationFrame(() => requestAnimationFrame(() => (html.style.overflowAnchor = anchor)));

          /* A reload inside the section: the browser restores the scroll position
             as soon as it can, and in development the page's stylesheet can land
             after that, while the section is still short, so the position gets
             clamped. Keep our own copy and put it back once the stage has its length.
             Only for a real reload, on the document's first mount: never after an
             in-app return to /home, and never on Back (a page restored from the
             back/forward cache drops the saved value). */
          const onHide = () => {
            try {
              sessionStorage.setItem(RESTORE_KEY, String(Math.round(window.scrollY)));
            } catch {}
          };
          const onShow = (e: PageTransitionEvent) => {
            if (!e.persisted) return;
            try {
              sessionStorage.removeItem(RESTORE_KEY);
            } catch {}
          };
          window.addEventListener("pagehide", onHide);
          window.addEventListener("pageshow", onShow);
          const first = firstMount;
          firstMount = false;
          try {
            const saved = Number(sessionStorage.getItem(RESTORE_KEY));
            sessionStorage.removeItem(RESTORE_KEY);
            const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming | undefined;
            const top = el.getBoundingClientRect().top + window.scrollY;
            if (
              first &&
              nav?.type === "reload" &&
              saved >= top &&
              saved < top + el.offsetHeight &&
              window.scrollY < saved - 2
            ) {
              window.scrollTo({ top: saved, behavior: "instant" });
            }
          } catch {}

          const q = <T extends Element = HTMLElement>(s: string) => el.querySelector(s) as T;
          const stage = q(".ab-stage");
          const frame = q(".ab-frame");
          const tilt = q(".ab-tilt");
          const photo = q(".ab-photo");
          const head = q(".ab-head");
          const hand = q(".ab-hand");
          const handLines = Array.from(hand.querySelectorAll<HTMLElement>(".ab-mask-in"));
          const rule = q(".ab-rule");
          const link = q<HTMLAnchorElement>(".ab-link");
          const rollWin = q(".ab-roll");
          const rollCol = q(".ab-roll-col");
          const words = Array.from(rollCol.querySelectorAll<HTMLElement>(".ab-word"));

          const lineEl = {} as Record<Exclude<Key, "none">, HTMLElement>;
          const movers = {} as Record<Exclude<Key, "none">, HTMLElement[]>;
          for (const k of KEYS) {
            lineEl[k] = q(`.ab-line[data-line="${k}"]`);
            movers[k] = Array.from(lineEl[k].querySelectorAll<HTMLElement>(".ab-mask-in"));
          }

          const cur = { key: "none" as Key, step: NaN, phase: "" as PhaseId | "", head: true, lib: false, word: -1 };

          /* static lines: SplitText line masks. Re-split on resize / font load;
             the line that is showing keeps its place, the others stay hidden. */
          for (const k of KEYS) {
            const target = lineEl[k].querySelector<HTMLElement>(".ab-split");
            if (!target) continue;
            SplitText.create(target, {
              type: "lines",
              mask: "lines",
              linesClass: "ab-l",
              autoSplit: true,
              onSplit(self) {
                movers[k] = self.lines as HTMLElement[];
                gsap.set(movers[k], { yPercent: 0 });
              },
            });
          }

          /* ── the slot ─────────────────────────────────────────── */
          const swap = (to: Key, animate: boolean) => {
            const from = cur.key;
            cur.key = to;
            const all = KEYS.flatMap((k) => movers[k]);
            gsap.killTweensOf(all);
            gsap.killTweensOf(KEYS.map((k) => lineEl[k]));
            for (const k of KEYS) {
              if (k === to || (animate && k === from)) continue;
              gsap.set(lineEl[k], { opacity: 0 });
              gsap.set(movers[k], { yPercent: 0 });
            }
            if (!animate) {
              if (to !== "none") {
                gsap.set(lineEl[to], { opacity: 1 });
                gsap.set(movers[to], { yPercent: 0 });
              }
              return;
            }
            if (from !== "none" && from !== to) {
              const f = from;
              gsap.to(movers[f], {
                yPercent: -105,
                ...OUT,
                onComplete: () => {
                  if (cur.key === f) return;
                  gsap.set(lineEl[f], { opacity: 0 });
                  gsap.set(movers[f], { yPercent: 0 });
                },
              });
            }
            if (to !== "none") {
              gsap.set(lineEl[to], { opacity: 1 });
              gsap.fromTo(movers[to], { yPercent: 105 }, { yPercent: 0, ...IN, delay: from !== "none" ? 0.16 : 0 });
            }
          };

          /* ── the rolling word ─────────────────────────────────── */
          let wordEm: number[] = [];
          const measureWords = () => {
            const fs = parseFloat(getComputedStyle(rollWin).fontSize) || 16;
            words.forEach((w) => (w.style.width = ""));
            wordEm = words.map((w) => w.offsetWidth / fs);
            if (cur.word >= 0) fold([cur.word]);
          };
          /* at rest only the current word has a width; the others fold to 0 so
             nothing overflows the window. While rolling, both words are full. */
          const fold = (keep: number[]) => words.forEach((w, i) => (w.style.width = keep.includes(i) ? "" : "0px"));
          const roll = (i: number, animate: boolean) => {
            const n = Math.max(0, Math.min(FIELDS.length - 1, i));
            const prev = cur.word;
            cur.word = n;
            const vars = { yPercent: (-100 * n) / FIELDS.length };
            const w = { width: `${(wordEm[n] ?? 4).toFixed(3)}em` };
            gsap.killTweensOf([rollCol, rollWin]);
            if (animate && prev >= 0 && n !== prev) {
              fold([prev, n]);
              gsap.to(rollCol, { ...vars, duration: 0.6, ease: "expo.out" });
              gsap.to(rollWin, { ...w, duration: 0.6, ease: "expo.out", onComplete: () => fold([n]) });
            } else {
              fold([n]);
              gsap.set(rollCol, vars);
              gsap.set(rollWin, w);
            }
          };

          /* ── heading and the Library line ─────────────────────── */
          const showHead = (on: boolean, animate: boolean) => {
            if (on === cur.head) return;
            cur.head = on;
            gsap.killTweensOf(head);
            if (!animate) gsap.set(head, { opacity: on ? 1 : 0, yPercent: 0 });
            else if (on)
              gsap.fromTo(
                head,
                { opacity: 0, yPercent: 30 },
                { opacity: 1, yPercent: 0, duration: 0.9, ease: "power4.out", delay: 0.12 },
              );
            else gsap.to(head, { opacity: 0, yPercent: -30, duration: 0.45, ease: "power2.in" });
          };
          const showLib = (on: boolean, animate: boolean) => {
            if (on === cur.lib) return;
            cur.lib = on;
            hand.dataset.on = on ? "1" : "0";
            gsap.killTweensOf([hand, rule, ...handLines]);
            // the masks open once the lines have landed, so the link's focus ring is whole
            hand.dataset.open = "0";
            if (!animate) {
              gsap.set(hand, { opacity: on ? 1 : 0 });
              gsap.set(handLines, { yPercent: 0 });
              gsap.set(rule, { scaleX: on ? 1 : 0 });
              hand.dataset.open = on ? "1" : "0";
              return;
            }
            if (on) {
              gsap.set(hand, { opacity: 1 });
              gsap.set(rule, { scaleX: 0, transformOrigin: "0% 50%" });
              gsap.fromTo(
                handLines,
                { yPercent: 105 },
                {
                  yPercent: 0,
                  ...IN,
                  delay: 0.22,
                  onComplete: () => {
                    if (cur.lib) hand.dataset.open = "1";
                  },
                },
              );
              gsap.to(rule, { scaleX: 1, duration: 0.8, ease: "power3.inOut", delay: 0.75 });
            } else {
              gsap.to(handLines, { yPercent: -105, ...OUT });
              gsap.to(rule, { scaleX: 0, duration: 0.3, ease: "power2.in", transformOrigin: "100% 50%" });
              gsap.set(hand, { opacity: 0, delay: OUT.duration + 0.05 });
            }
          };

          const apply = (phase: PhaseId, step: number, animate: boolean) => {
            const key = slotKey(phase, step);
            if (key !== cur.key) swap(key, animate);
            if (key === "roll" || cur.word < 0)
              roll(Math.max(0, step), animate && key === "roll" && cur.phase === "range" && step !== cur.step);
            if (animate && step !== cur.step && !Number.isNaN(cur.step)) smear.current?.kick(0.6);
            showHead(phase !== "handoff", animate);
            showLib(phase === "handoff", animate);
            cur.step = step;
            cur.phase = phase;
            stage.dataset.phase = phase;
            stage.dataset.step = String(step);
          };

          /* ── scrubbed: the portrait opens, then gives the stage away ── */
          const openEase = gsap.parseEase("power2.inOut");
          const awayEase = gsap.parseEase("power3.inOut");
          let corner = { x: 0, y: 0 };
          const measureCorner = () => {
            const cs = getComputedStyle(stage);
            const o = offsetIn(frame, stage);
            const right = stage.clientWidth - parseFloat(cs.paddingRight);
            const top = parseFloat(cs.paddingTop);
            corner = { x: right - (o.x + frame.offsetWidth), y: top - o.y };
          };

          const scrub = (p: number) => {
            objects.current?.update(p);
            // arrival: a vertical slit opens to the square, the photo settles from a zoom
            const open = openEase(openAmount(p));
            // end of who: the frame shrinks toward the top right and closes back
            // to a slit, so the open side is empty when the range phase's objects rain in
            const w = phaseLocal(p, "who");
            const r = Math.max(0, (w - (1 - AWAY)) / AWAY);
            const away = awayEase(r);
            const close = awayEase(Math.min(1, Math.max(0, (r - 0.45) / 0.55)));
            const side = (49 * Math.max(1 - open, close)).toFixed(3);
            tilt.style.clipPath = `inset(0% ${side}% 0% ${side}% round 4px)`;
            gsap.set(photo, { scale: 1.15 - 0.15 * open });
            smear.current?.set({ smear: 1 - openAmount(p) });
            gsap.set(frame, {
              x: corner.x * away,
              y: corner.y * away,
              scale: 1 - 0.58 * away,
              transformOrigin: "100% 0%",
              visibility: close >= 1 ? "hidden" : "visible",
            });
            // closed: the portrait's renderer stops entirely; it wakes (and redraws) when reopened
            smear.current?.sleep(close >= 1);
          };

          let progress = 0;
          const update = (p: number, animate: boolean) => {
            progress = p;
            scrub(p);
            const phase = phaseAt(p);
            const step = rangeStep(p);
            if (phase !== cur.phase || step !== cur.step) apply(phase, step, animate);
          };

          const onRefresh = () => {
            measureWords();
            measureCorner();
            if (cur.word >= 0) roll(cur.word, false);
            scrub(progress);
          };
          ScrollTrigger.addEventListener("refresh", onRefresh);

          measureWords();
          measureCorner();
          const st = ScrollTrigger.create({
            trigger: el,
            start: "top top",
            end: "bottom bottom",
            onUpdate: (self) => update(self.progress, true),
          });
          update(st.progress, false);
          document.fonts?.ready.then(() => ScrollTrigger.refresh());

          /* keyboard: the Library link is hidden until the hand-off; focusing it brings the hand-off */
          const onFocus = () => {
            if (cur.phase === "handoff") return;
            scrollToTarget(st.start + 0.93 * (st.end - st.start));
          };
          link.addEventListener("focus", onFocus);

          /* ── pointer: tilt and the lens; the objects lean toward it ── */
          let offPointer = () => {};
          if (fine) {
            const stageMove = (e: PointerEvent) => {
              const r = stage.getBoundingClientRect();
              objects.current?.pointer({ x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height });
            };
            const stageLeave = () => objects.current?.pointer(null);
            stage.addEventListener("pointermove", stageMove);
            stage.addEventListener("pointerleave", stageLeave);
            const rx = gsap.quickTo(tilt, "rotationX", { duration: 0.6, ease: "power3.out" });
            const ry = gsap.quickTo(tilt, "rotationY", { duration: 0.6, ease: "power3.out" });
            const move = (e: PointerEvent) => {
              // the frame's own box, not the tilted one, so hover never flickers
              const r = frame.getBoundingClientRect();
              const x = (e.clientX - r.left) / r.width;
              const y = (e.clientY - r.top) / r.height;
              ry((x - 0.5) * 8);
              rx(-(y - 0.5) * 8);
              smear.current?.pointer({ x, y });
            };
            const leave = () => {
              rx(0);
              ry(0);
              smear.current?.pointer(null);
            };
            frame.addEventListener("pointermove", move);
            frame.addEventListener("pointerleave", leave);
            offPointer = () => {
              stage.removeEventListener("pointermove", stageMove);
              stage.removeEventListener("pointerleave", stageLeave);
              objects.current?.pointer(null);
              frame.removeEventListener("pointermove", move);
              frame.removeEventListener("pointerleave", leave);
            };
          }

          return () => {
            cancelAnimationFrame(unpin);
            window.removeEventListener("pagehide", onHide);
            window.removeEventListener("pageshow", onShow);
            html.style.overflowAnchor = anchor;
            fold(words.map((_, i) => i));
            ScrollTrigger.removeEventListener("refresh", onRefresh);
            link.removeEventListener("focus", onFocus);
            offPointer();
            tilt.style.clipPath = "";
            delete stage.dataset.phase;
            delete stage.dataset.step;
            delete hand.dataset.on;
            delete hand.dataset.open;
            smear.current?.sleep(false);
            el.classList.remove("ab-live");
            smear.current?.set({ smear: 0 });
          };
        },
      );

      return () => mm.revert();
    },
    { scope: root },
  );

  return (
    <section id="about" ref={root} className="ab" aria-labelledby="about-title">
      <div className="ab-stage">
        <Objects ref={objects} className="ab-objects" />
        <div className="ab-frame">
          <div className="ab-tilt">
            <Smear
              ref={smear}
              className="ab-photo"
              src="/images/about-photo.jpg"
              alt="Bhavith, grinning, in round sunglasses and a dark polo, blurred by movement, at night"
            />
          </div>
        </div>

        <div className="ab-text">
          <div className="ab-head">
            <Echo as="h2" layers={4} className="ab-title" id="about-title">
              Bhavith.
            </Echo>
          </div>

          <div className="ab-slot">
            <p className="ab-line" data-line="who">
              <span className="ab-split">Biomedical engineer.</span>
            </p>
            <p className="ab-line" data-line="field">
              <span className="ab-split">I don&rsquo;t stay in one field.</span>
            </p>
            <p className="ab-line" data-line="roll">
              <span className="ab-mask">
                <span className="ab-mask-in">
                  I work on{" "}
                  <span className="ab-roll" aria-hidden="true">
                    <span className="ab-roll-col">
                      {FIELDS.map((f) => (
                        <span key={f} className="ab-word">
                          {f}
                        </span>
                      ))}
                    </span>
                  </span>
                  <span className="ab-roll-stop" aria-hidden="true">
                    .
                  </span>
                  <span className="ab-roll-plain">devices, wearables, BCIs, software, research and dashboards.</span>
                </span>
              </span>
            </p>
            <p className="ab-line" data-line="once">
              <span className="ab-split">Usually more than one thing at once.</span>
            </p>
          </div>
        </div>

        <div className="ab-still">
          <Image
            src="/images/about/objects-still-bci.webp"
            alt="A reaction timer, a helmet, a BCI headset, a laptop, a benchtop instrument and a monitor, floating together in the night"
            fill
            sizes="(min-width: 900px) 46rem, 100vw"
          />
        </div>

        <p className="ab-hand">
          <span className="ab-mask">
            <span className="ab-mask-in">The work is in</span>
          </span>{" "}
          <span className="ab-mask">
            <span className="ab-mask-in">
              <Link href="/channels" className="ab-link">
                the Index
                <span className="ab-rule" aria-hidden="true" />
              </Link>
              .
            </span>
          </span>
        </p>
      </div>
    </section>
  );
}
