import { PORTFOLIO_URL } from '../../lib/site';
import type { RoomHandle } from '../engine/engine';
import { h } from './dom';

/**
 * Where the window leads: the owner's portfolio (lib/site.ts PORTFOLIO_URL), whose first screen is
 * the same sky photo. The engine flies the camera through the glass and says when the sky fills
 * the picture (`outside` events); this lays the photo over the canvas, cropped as the portfolio
 * crops it, holds it with one quiet line, and sends the browser there. No title is drawn here:
 * the portfolio draws its own.
 *
 * Coming back with the browser's Back: a fresh load starts the room again; a page restored from
 * the back cache is reset to home with the sky cleared (`pageshow`). If the portfolio has not
 * opened after a few seconds (offline), the line offers the way back and a plain link.
 *
 * Test hook: `?portfolio=hold` in the URL stops before navigating (captures, verify). Escape or
 * the line's "Back to the room" then returns.
 */
const STUCK_MS = 4000;

export function mountOutside(container: HTMLElement, handle: RoomHandle, assetBase: string): () => void {
  const hold = new URLSearchParams(location.search).get('portfolio') === 'hold';
  let sky: HTMLElement | null = null;
  let back: HTMLButtonElement | null = null;
  let link: HTMLAnchorElement | null = null;
  let stuck = 0;
  let leaving = false;

  const offer = () => {
    if (back) back.hidden = false;
    if (link) link.hidden = false;
  };

  const show = () => {
    if (!sky) {
      const img = h('img', { alt: '', decoding: 'async' });
      img.src = `${assetBase}tex/sky.jpg`;
      back = h('button', { type: 'button' }, 'Back to the room');
      back.hidden = true;
      back.addEventListener('click', () => void handle.comeInside());
      link = h('a', { rel: 'noopener' }, 'Open it');
      link.href = PORTFOLIO_URL;
      link.hidden = true;
      const line = h('p', { class: 'sky-hold-line', role: 'status' }, h('span', {}, 'Opening the portfolio…'), link, back);
      sky = h('div', { class: 'sky-hold' }, img, line);
      container.appendChild(sky);
    }
    void sky.offsetWidth; // the transition runs from opacity 0
    sky.dataset.on = '1';
    container.dataset.outside = '1';
  };

  const clear = () => {
    window.clearTimeout(stuck);
    leaving = false;
    delete container.dataset.outside;
    sky?.remove();
    sky = null;
    back = null;
    link = null;
  };

  const go = () => {
    if (hold) {
      offer();
      return;
    }
    leaving = true;
    stuck = window.setTimeout(offer, STUCK_MS);
    location.assign(PORTFOLIO_URL);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && sky?.dataset.on === '1') {
      e.stopPropagation();
      void handle.comeInside();
    }
  };
  // Back from the portfolio into a page the browser kept: it is still holding the sky
  const onPageShow = (e: PageTransitionEvent) => {
    if (!e.persisted && !leaving) return;
    if (sky || leaving) {
      clear();
      handle.comeInside(true);
    }
  };
  window.addEventListener('keydown', onKey, true);
  window.addEventListener('pageshow', onPageShow);

  const off = handle.events.on('outside', ({ phase }) => {
    if (phase === 'cover') show();
    else if (phase === 'arrived') go();
    else if (phase === 'return') {
      window.clearTimeout(stuck);
      leaving = false;
      if (sky) sky.dataset.on = '0';
    } else if (phase === 'inside') clear();
  });

  return () => {
    off();
    window.removeEventListener('keydown', onKey, true);
    window.removeEventListener('pageshow', onPageShow);
    clear();
  };
}
