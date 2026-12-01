import type { RoomEvents } from '../engine/events';
import { echo, h } from './dom';

export interface LoaderOptions {
  /** Still rendered from the home camera; shown until the room is entered. */
  still: string;
  /** Called once when the visitor comes in (also the audio unlock point). */
  onEnter?: () => void;
  /** Switch to the text view. */
  onPages: () => void;
}

/**
 * Loader: the Blender still, the name, one hairline that fills. When the room
 * is ready it waits for one click (or Enter), then fades over the live room.
 */
export function mountLoaderHost(container: HTMLElement, events: RoomEvents, opts: LoaderOptions): () => void {
  const el = h('div', { class: 'loader', 'data-state': 'loading' });
  const still = h('img', { class: 'loader-still', alt: '', decoding: 'async' });
  still.addEventListener('error', () => still.remove());
  still.src = opts.still;

  const name = echo('h1', 'loader-name', 'Bhavith Parna');
  const rule = h('div', { class: 'loader-rule' }, h('i'));
  const status = h('span', { role: 'status', 'aria-live': 'polite' }, 'Lighting the room');
  const pages = h('button', { type: 'button', class: 'loader-pages' }, 'Read the pages instead');
  const enter = h('button', { type: 'button', class: 'loader-enter' }, 'Come in');
  enter.hidden = true;
  const line = h('div', { class: 'loader-line' }, h('span', {}, status, enter), pages);
  el.append(still, h('div', { class: 'loader-body' }, name, rule, line));
  container.appendChild(el);
  container.dataset.loading = '1';

  let state: 'loading' | 'ready' | 'leaving' | 'gone' = 'loading';
  let timer = 0;

  const leave = () => {
    if (state !== 'ready') return;
    state = 'leaving';
    el.dataset.state = 'leaving';
    delete container.dataset.loading;
    opts.onEnter?.();
    timer = window.setTimeout(() => {
      state = 'gone';
      el.remove();
    }, 1200);
  };

  pages.addEventListener('click', (e) => {
    e.stopPropagation();
    opts.onPages();
  });
  el.addEventListener('click', leave);
  const onKey = (e: KeyboardEvent) => {
    if (state === 'ready' && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      leave();
    }
  };
  window.addEventListener('keydown', onKey);

  const offs = [
    events.on('progress', (p) => {
      if (state !== 'loading') return;
      rule.style.setProperty('--p', String(Math.min(1, p.overall)));
      status.textContent = `Lighting the room  ${String(Math.round(p.overall * 100)).padStart(2, '0')}`;
    }),
    events.on('ready', () => {
      if (state !== 'loading') return;
      state = 'ready';
      el.dataset.state = 'ready';
      rule.style.setProperty('--p', '1');
      status.hidden = true;
      enter.hidden = false;
      enter.focus({ preventScroll: true });
    }),
    events.on('error', (e) => {
      status.hidden = false;
      enter.hidden = true;
      status.textContent = `The room could not load (${e.message})`;
    }),
  ];

  return () => {
    for (const off of offs) off();
    window.removeEventListener('keydown', onKey);
    window.clearTimeout(timer);
    delete container.dataset.loading;
    el.remove();
  };
}
