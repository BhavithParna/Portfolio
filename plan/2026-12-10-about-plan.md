# About "Doesn't sit still" Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the About section of `/home` with one fixed stage where the owner's portrait and seven short lines move through six scroll phases, all driven by one blur/echo idea.

**Architecture:** A tall section holds a CSS-sticky 100svh stage. One ScrollTrigger (no pin) reports section progress 0..1; pure functions in `aboutPhases.ts` turn progress into a phase, a rolling-word index and shader amounts. `Smear.tsx` draws the portrait on an `ogl` plane with a directional smear shader and exposes an imperative handle; `About.tsx` owns layout, copy, text timelines and wiring.

**Tech Stack:** Next.js 16.2.5 (read `site/node_modules/next/dist/docs/` first, per `site/AGENTS.md`), React 19, GSAP 3.15 (ScrollTrigger, SplitText, `@gsap/react`), Lenis, `ogl` 1.0, Node test runner (`npm test` in `site/`), `playwright-core` from `.work/tools/` for screenshots.

**Spec:** `plan/2026-12-10-about-design.md`. Design guidance for every task: `~/.claude/plugins/marketplaces/claude-plugins-official/plugins/frontend-design/skills/frontend-design/SKILL.md`, and `plan/reviews/about-skill-rules.md` if it exists.

## Global Constraints

- Change only the About section. Do not edit `Hero.tsx`, `Contact.tsx`, the Library, Builds, the masthead, the room, or `globals.css` rules that other sections use. If another change seems needed, stop and report it instead of making it.
- No new dependencies.
- No builds, project photos, awards, college, city or hobbies in the section.
- Never: scroll or tick rails, meta tags, mono all-caps labels, numbered notes or lists, full-bleed photos, small text (nothing under 1.125rem), sub-lines under headings, text that clips or overflows its column, panels or cards, faint links, arrows appended to links.
- Fonts only through existing variables: `--ed-display` (Playfair), `--ed-body` (Newsreader), Geist for UI. Colours from `edition.css` tokens (`--ed-cream`, `--ed-navy`, `--ed-ember`).
- `Echo` is used exactly once in the section (the heading).
- Copy is exactly the seven lines in the spec; do not add words.
- Reduced motion: no sticky stage, no canvas; sharp still portrait, every line visible, the rolling word shown as the plain sentence `I work on devices, wearables, drones, software, research and dashboards.`
- No WebGL: plain image, everything else works.
- Works at 390px wide. The canvas does not render while the section is off screen.
- Do not commit. The overseer leaves commits to the owner.

## Review Focus

1. Page reloaded or deep-linked in the middle of the section: the stage must show that phase's line and portrait state at once, without needing earlier phases to have played.
2. Fast scroll or an anchor jump across several phases (masthead link to Contact): no line left stuck on screen, no two lines overlapping.
3. Window resize or phone rotation mid-section: lines re-split, canvas matches the frame, nothing clips.
4. Portrait slow to load or failing: the frame shows the plain image or the night colour, never a black or white square, and no layout jump when the canvas takes over.
5. Touch devices and WebGL context loss: no pointer tilt on touch; on context loss the plain image shows.

Items 1 and 2 are pinned by tests in Task 1 (state is a pure function of progress) and by shots in Task 4. Items 3 to 5 are pinned by shots and checks in Task 4.

---

### Task 1: Phase maths (`aboutPhases.ts`)

**Files:**
- Create: `site/components/sections/aboutPhases.ts`
- Test: `site/scripts/about-phases.test.mjs` (same style as the other `site/scripts/*.test.mjs`; run through `scripts/register-ts.mjs`)

**Interfaces:**
- Produces:

```ts
export const FIELDS = ["devices", "wearables", "drones", "software", "research", "dashboards"] as const;
export type PhaseId = "arrival" | "who" | "range" | "atOnce" | "fact" | "handoff";
export const PHASES: readonly { id: PhaseId; start: number; end: number }[];
// arrival 0–0.14, who 0.14–0.28, range 0.28–0.56, atOnce 0.56–0.74, fact 0.74–0.84, handoff 0.84–1
export function phaseAt(p: number): PhaseId;               // p clamped to 0..1; a boundary belongs to the later phase; p=1 is "handoff"
export function phaseLocal(p: number, id: PhaseId): number; // 0..1 within that phase, clamped
export function rangeStep(p: number): number;               // -1 while the "I don't stay in one field." line shows (first 25% of range, and before range); then 0..5 = index into FIELDS, each an equal share of the remaining 75%; 5 after range
export function openAmount(p: number): number;              // 0→1 linearly across arrival, 1 afterwards
export function splitAmount(p: number): number;             // 0 outside atOnce; inside: 0→1 over the first 35%, 1 until 65%, 1→0 by the end
```

- [ ] **Step 1: Write the failing tests** with these assertions: `phaseAt(-1)==="arrival"`, `phaseAt(0.14)==="who"`, `phaseAt(0.5)==="range"`, `phaseAt(1)==="handoff"`, `phaseAt(2)==="handoff"`; `phaseLocal(0.42,"range")` ≈ 0.5; `phaseLocal(0.9,"who")===1`; `rangeStep(0.2)===-1`, `rangeStep(0.30)===-1`, `rangeStep(0.351)===0`, `rangeStep(0.559)===5`, `rangeStep(0.9)===5`; `openAmount(0.07)` ≈ 0.5, `openAmount(0.5)===1`; `splitAmount(0.5)===0`, `splitAmount(0.65)===1`, `splitAmount(0.74)===0`; and over 1001 evenly spaced p from 0 to 1, the index of `phaseAt(p)` in `PHASES` never decreases and `rangeStep(p)` never decreases.
- [ ] **Step 2: Run** `cd site && npm test` and confirm the new file fails because the module is missing.
- [ ] **Step 3: Implement** the module. Pure functions, no imports from React, GSAP or the DOM.
- [ ] **Step 4: Run** `cd site && npm test` and `npm run typecheck`; all pass.

### Task 2: Portrait smear (`Smear.tsx`)

**Files:**
- Create: `site/components/sections/Smear.tsx`, `site/components/sections/smear.glsl.ts` (the two shader strings)
- Read first: `site/components/edition/velocity.ts`, `site/components/edition/lenis.ts` (`prefersReducedMotion`), and one existing `ogl` user (`site/components/Balatro.tsx` or `FaultyTerminal.tsx`) for the project's setup and cleanup pattern.

**Interfaces:**
- Produces:

```ts
export type SmearHandle = {
  /** absolute amounts, each 0..1; omitted keys keep their value */
  set(v: { smear?: number; split?: number }): void;
  /** a short extra smear that decays to 0 in about 0.6s; strength 0..1, default 0.6 */
  kick(strength?: number): void;
  /** pointer position inside the frame, 0..1 each; null when it leaves */
  pointer(pos: { x: number; y: number } | null): void;
};
export const Smear: ForwardRefExoticComponent<
  { src: string; alt: string; className?: string } & RefAttributes<SmearHandle>
>;
```

Behaviour the shader and component must have:
- The root is a square box that fills its parent. It always renders a `next/image` (`fill`, `sizes="(min-width: 900px) 40vw, 62vw"`) carrying the `alt`. A canvas sits over it and fades in over 0.3s only after the texture has uploaded, so there is never an empty frame.
- Smear: N taps along one axis (mostly horizontal, tilted about 12 degrees, matching the streaks already in the photo), 24 taps on desktop and 12 when `matchMedia("(max-width: 899px)")`, with a small red/blue offset that grows with the amount. At amount 0 the output equals the photo.
- Total smear each frame = clamp(set.smear + |scroll velocity| × k + kick, 0, 1), with k chosen so an ordinary wheel flick reaches about 0.5. Velocity comes from `onVelocity`.
- Split: at amount s the image is drawn as three exposures offset horizontally by −s×18%, 0 and +s×18% of the frame width, the side ones at 55% strength, blended so the centre stays readable. At 0 it equals the photo.
- Pointer: while a pointer position is set, a soft circle of about 22% of the frame around it drags a local smear in the pointer's direction of travel, fading in 0.4s after it stops or leaves.
- Renders only while the root intersects the viewport (IntersectionObserver) and only on frames where any input changed or a decay is running. DPR capped at 2.
- Reduced motion, WebGL unavailable, or `webglcontextlost`: no canvas (or canvas removed); the image stays. The handle methods become no-ops.
- Full cleanup on unmount: velocity listener, observer, GL resources.

- [ ] **Step 1: Write the shaders and component** to the interface and behaviour above.
- [ ] **Step 2: Build a throwaway check page** at `site/app/smear-check/page.tsx` showing the component at 480px with three range sliders (smear, split, kick button) on a navy background. Run `cd site && npm run dev`, open `/smear-check`, and take screenshots with `playwright-core` (from `/Users/bhavi/Documents/Portfolio/.work/tools/node_modules`, launch with `--enable-unsafe-swiftshader --use-gl=angle --use-angle=swiftshader`) at smear 0, 0.5, 1 and split 0.5, 1 into `.work/shots/about/smear/`. Look at them: 0 must be the clean photo; 1 must still read as a person.
- [ ] **Step 3: Delete** `site/app/smear-check/` before finishing.
- [ ] **Step 4: Run** `cd site && npm run typecheck && npm run lint`; both pass.

### Task 3: The stage (`About.tsx`, `about.css`)

**Files:**
- Rewrite: `site/components/sections/About.tsx`, `site/components/sections/about.css`
- Read first: the spec, `site/components/edition/Echo.tsx`, `Reveal.tsx`, `SmoothScroll.tsx`, `edition.css`, and the top of the current `about.css` (the gradient that lets the section come up over the hero's night must be kept).

**Interfaces:**
- Consumes: everything Task 1 produces; `Smear` and `SmearHandle` from Task 2.
- Produces: `export default function About()` with root `<section id="about" className="ab">`, and on the stage element the attributes `data-phase` (a `PhaseId`) and `data-step` (the `rangeStep` value), updated on scroll. Task 4 reads these.

Decisions:
- Structure: `section.ab` (height 500svh desktop, 440svh under 900px) > `div.ab-stage` (`position: sticky; top: 0; height: 100svh`). Inside: a text column and the portrait frame. Desktop: frame right of centre, `width: min(40vw, 68svh)`, square, 6px radius at most, text column to its left, both vertically centred. Under 900px: frame on top at 62vw, text below.
- Portrait: `<Smear src="/images/about-photo.jpg" alt="Bhavith, grinning, in round sunglasses and a dark polo, blurred by movement, at night" />`.
- Heading: `<Echo as="h2" layers={4}>Bhavith.</Echo>`, Playfair, `clamp(3rem, 6.5vw, 6.5rem)`. It stays through phases 1 to 5.
- One line slot under the heading, Playfair, `clamp(1.75rem, 3.2vw, 3.5rem)`, max width of the column, wrapping allowed. Exactly one line occupies it at a time: who → `Biomedical engineer.`; range step −1 → `I don't stay in one field.`; range steps 0..5 → `I work on ` + the rolling word; atOnce → `Usually more than one thing at once.`; fact → `Graduating in 2027.`
- What is on screen is a pure function of (`data-phase`, `data-step`). On each change the outgoing line leaves upward through its mask (0.45s) and the incoming rises through it (0.9s, `power4.out`, lines 0.08s apart, SplitText lines), and any in-flight tween is killed first, so a jump across phases lands on the right line with nothing stuck. On mount, the state for the current progress is set without animation.
- Rolling word: a fixed-height window one line tall; the six words sit in a column that moves by one line per step (0.6s `expo.out`); width animates to the current word so `I work on` does not jump. Each step change calls `smear.kick(0.6)`.
- Arrival: the frame's `clip-path` opens from a vertical slit (`inset(0 49% 0 49%)`) to full, and the photo's scale goes 1.15 → 1, both scrubbed by `openAmount`; `smear.set({ smear: 1 - openAmount })`.
- At once: `smear.set({ split: splitAmount(p) })` every update.
- Pointer (only when `matchMedia("(hover: hover) and (pointer: fine)")`): the frame tilts up to 4 degrees on each axis toward the pointer with a 0.6s ease, and the position is passed to `smear.pointer`.
- Hand-off: across the phase the frame scales to 0.42 and moves toward the top right of the stage, the heading and line slot leave, and `The work is in the Library.` comes to the centre in Playfair at `clamp(2.25rem, 5vw, 5rem)`. `the Library` is a `next/link` to `/library` in `--ed-ember` with a 2px underline that draws from left to right (0.8s); it has a visible focus ring.
- Reduced motion and no-JS: the section is normal height, not sticky; portrait, heading and all lines stacked in order, the fields sentence from Global Constraints in place of the roll, the Library line last. Build this as the base CSS, and add the stage layout under `@media (prefers-reduced-motion: no-preference)` with a class the script sets once it has mounted.
- All ScrollTriggers use the window scroller (Lenis drives it). Wrap in `gsap.matchMedia` and revert on unmount.

- [ ] **Step 1: Write the base (reduced-motion) markup and CSS**; check it at 1440 and 390 with reduced motion emulated.
- [ ] **Step 2: Add the sticky stage layout and the progress wiring** (`data-phase`, `data-step`, arrival, split, hand-off).
- [ ] **Step 3: Add the line slot transitions and the rolling word.**
- [ ] **Step 4: Add the pointer tilt and lens.**
- [ ] **Step 5: Run** `cd site && npm run typecheck && npm run lint && npm test`; all pass. Run Task 4's script and look at every shot before reporting.

### Task 4: Screenshot harness

**Files:**
- Create: `site/scripts/about-shots.mjs`
- Read first: `scripts/room/capture.mjs` (how this repo loads `playwright-core` from `.work/tools`, the SwiftShader flags and the font route). On this Mac, launch the bundled Chromium (no `executablePath`); if that fails, use `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`.

**Interfaces:**
- Consumes: `#about`, `.ab-stage[data-phase][data-step]` from Task 3.
- Produces: `node site/scripts/about-shots.mjs <baseUrl> <outDir>` writing PNGs and `report.txt`.

The script, for viewports 1440x900 and 390x844 (the second with touch and a phone user agent):
- scrolls to section top + progress × (section height − viewport height) for progress 0.07, 0.21, 0.31, 0.40, 0.50, 0.65, 0.79, 0.93, waits 1.4s, saves `<vp>-p<progress>.png`, and records `data-phase` and `data-step` in the report;
- reloads the page while scrolled to progress 0.65 and saves `<vp>-reload.png` (Review Focus 1);
- jumps from the top of the page straight to the bottom, back to progress 0.21, saves `<vp>-jump.png`, and records how many line elements are visible in the slot (must be 1) (Review Focus 2);
- on desktop, resizes to 1024x700 at progress 0.40 and saves `1440-resized.png` (Review Focus 3);
- blocks the portrait request in a fresh context and saves `<vp>-noimage.png` at 0.21 (Review Focus 4);
- with `reducedMotion: "reduce"`, saves full-section shots `<vp>-reduced.png`;
- saves the last hero screen and the first Contact screen as `<vp>-before.png` and `<vp>-after.png`;
- writes every console error and page error to the report, and for each shot whether any element inside `.ab` has `scrollWidth > clientWidth` (clipped text).

- [ ] **Step 1: Write the script.**
- [ ] **Step 2: Run it** against the current (old) About to prove it runs end to end; missing `data-phase` is reported as `none`, not a crash.

### Task 5: Review and polish

- [ ] **Step 1 (overseer):** run the harness on the finished section and read every shot and the report.
- [ ] **Step 2 (fresh reviewer agent):** critique the shots and the code against the spec, the Global Constraints and the frontend-design skill; list defects by severity.
- [ ] **Step 3 (builder agent):** fix what the overseer accepts; rerun the harness.
- [ ] **Step 4:** `cd site && npm run typecheck && npm run lint && npm test && npm run build` all pass; `git status` shows changes only in the About files, the new helpers, the test, the script and `plan/`.
