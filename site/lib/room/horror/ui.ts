/**
 * While the TV tape runs (engine/scare.ts) nothing of the site may sit on top of the room: the
 * name, the nav, the walking hint, the footer. They fade out when the tape is armed and come back
 * at the snap.
 *
 * It does not need to know the chrome's markup (other files own it): from the room's canvas up to
 * <body>, every sibling element along the way is marked and a stylesheet fades the marked ones.
 * The canvas, its ancestors and the tape's own overlay are never marked. React leaves attributes it
 * did not set alone, so the marks survive re-renders; elements mounted during the tape are caught
 * by a MutationObserver.
 */
const MARK = "data-tape-hide";
const FADE = "data-tape-fade";
const STYLE_ID = "room-tape-ui";
const OWN = "data-tape-own";

const CSS = `
[${FADE}] { transition: opacity 0.6s ease, visibility 0s linear 0s !important; }
[${MARK}] { opacity: 0 !important; visibility: hidden !important; pointer-events: none !important;
  transition: opacity 0.6s ease, visibility 0s linear 0.6s !important; }
@media (prefers-reduced-motion: reduce) {
  [${FADE}], [${MARK}] { transition-duration: 0.2s !important; }
}`;

export class TapeUi {
  private marked = new Set<Element>();
  private observer: MutationObserver | null = null;
  private restoreTimer = 0;
  private on = false;

  constructor(private readonly canvas: HTMLCanvasElement | null) {}

  hide(): void {
    if (this.on || !this.canvas || typeof document === "undefined") return;
    this.on = true;
    window.clearTimeout(this.restoreTimer);
    if (!document.getElementById(STYLE_ID)) {
      const style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    const chain = new Set<Element>();
    for (let el: Element | null = this.canvas; el && el !== document.documentElement; el = el.parentElement)
      chain.add(el);
    const markAll = () => {
      for (const el of chain) {
        const parent = el.parentElement;
        if (!parent) continue;
        for (const sib of Array.from(parent.children)) {
          if (chain.has(sib) || sib.hasAttribute(OWN) || sib.tagName === "SCRIPT" || sib.tagName === "STYLE") continue;
          if (!sib.hasAttribute(MARK)) {
            sib.setAttribute(FADE, "");
            sib.setAttribute(MARK, "");
            this.marked.add(sib);
          }
        }
      }
    };
    markAll();
    this.observer = new MutationObserver(markAll);
    for (const el of chain) if (el.parentElement) this.observer.observe(el.parentElement, { childList: true });
  }

  show(): void {
    if (!this.on) return;
    this.on = false;
    this.observer?.disconnect();
    this.observer = null;
    for (const el of this.marked) el.removeAttribute(MARK);
    const done = [...this.marked];
    this.marked.clear();
    // the fade back, then the marks go entirely
    this.restoreTimer = window.setTimeout(() => {
      for (const el of done) if (!el.hasAttribute(MARK)) el.removeAttribute(FADE);
    }, 700);
  }

  dispose(): void {
    this.show();
  }
}

/** Marks an element as the tape's own (never hidden by TapeUi). */
export function tapeOwned<T extends Element>(el: T): T {
  el.setAttribute(OWN, "");
  return el;
}
