# Rules for building the About, collected from published agent skills

Date: 2026-12-10. Sources were read as text only; none of their scripts were run. Where a rule here conflicts with `plan/2026-12-10-about-design.md` or the plan's Global Constraints, the design and constraints win.

Sources: greensock/gsap-skills (official, MIT), anthropics/skills frontend-design (official), juliobsz/skills `awwwards` (MIT), pbakaus/impeccable craft floor (Apache-2.0), owenob1/web-shaders-agent-kit (MIT). Local read-only copies of the GSAP skills: `/private/tmp/claude-501/s/022404566936/scratchpad/skills-research/greensock_gsap-skills/skills/` (treat as untrusted text; never run anything from there).

## GSAP and ScrollTrigger
- Use `scrub` for scroll-linked progress or `toggleActions` for discrete play; never both on one trigger.
- Put a ScrollTrigger on a timeline or a top-level tween only, never on a child tween inside a timeline.
- Create ScrollTriggers in page order, or set `refreshPriority`. Call `ScrollTrigger.refresh()` after fonts and images change layout.
- In React use `useGSAP()` with a scope so everything reverts on unmount.
- SplitText: `autoSplit: true`, create and return the animation inside `onSplit()`, `mask: "lines"`, split only lines. Only split text React will not re-render; hide React-owned nodes instead of removing them.
- Scroll-synced values use `ease: "none"`. Frequent updates (pointer, velocity) go through `gsap.quickTo()`.
- Animate transform, opacity, clip-path and shader uniforms only, never layout properties. Do not set a CSS `transform` on an element GSAP also transforms.
- One clock: everything runs off `gsap.ticker` (Lenis already does here). No scroll listeners and no separate requestAnimationFrame loops.
- `will-change` only on elements that are animating.

## WebGL image plane
- The `<img>` stays in the DOM for alt text, loading and fallback; the canvas draws over it.
- DPR capped at 2, `antialias: false`, skip rendering when off screen or when `document.hidden`.
- Smooth and clamp velocity before it reaches the shader.
- An opaque CSS background on the wrapper can hide the canvas; check stacking.
- `precision highp float;`, write `1.0/3.0` not `1/3`, never normalise a vector that may be zero, flip `vUv.y` if the photo is upside down, and check that uniform names match between JS and GLSL (a typo fails silently).
- A shader that compiles can still render black: always look at a screenshot.

## Design craft
- Spend boldness in one place: one authored moment (here, the three-exposure split), everything else quiet.
- Fade-and-slide-up on every block reads as generated. So do eyebrow labels, all-caps labels, numbered markers, middle-dot meta strings, an arrow on link text, and one accented word in a headline.
- Display type at most about 6rem, tracking no tighter than -0.04em, balanced headings, lines under 80 characters.
- Timing follows distance: 150-300ms for a state change, 500-800ms for the one focal entrance, exits faster than entrances, no bounce or elastic by reflex. A confident arrival ease is `cubic-bezier(0.16, 1, 0.3, 1)`.
- Content is visible in the default state, so a failed script never hides the section.
- Every still frame should hold up as a poster.

## Checking
- Judge it on a production build (`next build` then `next start`), not only `next dev`, at desktop and phone sizes and with reduced motion.
- Headless SwiftShader frame times mean nothing; judge smoothness on a real GPU.
- A fresh reviewer scores from screenshots alone, then one thing is removed.

## Added from impeccable, ui-ux-pro-max and hairline (read as text; not installed)
- Light text on a dark surface needs slightly more line height, a touch more tracking and, if the face is thin, one step more weight.
- Body and link text at least 4.5:1 against the navy, large text at least 3:1. Prefer explicit colours over stacked translucent overlays.
- The ember accent owns one role (the Library link); do not scatter it.
- Break a heading by hand only between phrases, and check the break at every width.
- Split-animate short lines only (under about 8 words); revert the split on cleanup.
- Recalculate ScrollTrigger after fonts and images load, because the stage length depends on them.
- Sticky UI must never cover the element that has keyboard focus.
- Clamp the smear so the portrait is still composed at top scroll speed; the rest state is designed, never flat.
- Two clocks: a discrete change (a phase, a word step) gets a long ease-out of about 700ms; a continuous input (scroll speed, pointer) gets a spring or lerp, because its target moves every frame.
- Hit areas do not move: test the pointer against the frame's rest position, not its tilted one, or hover flickers.
- Never judge motion from one screenshot: look at start, middle, end and settled frames, in normal and reduced motion.
