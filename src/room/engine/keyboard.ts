import type { Manifest } from '../manifest';

export interface KeyboardHandlers {
  /** An item received focus: mark the object in the scene and make sure it can be seen. */
  focus(propId: string): void;
  /** Focus left the list altogether. */
  blur(): void;
  /** Enter / Space / click on an item. */
  select(propId: string, e: KeyboardEvent | MouseEvent): void;
}

/**
 * The room's DOM equivalent (plan 4.5): a visually hidden, focusable list of
 * real buttons and links named after the objects. Tab walks the objects in the
 * order given (engine: a left-to-right sweep of the home picture, focus-order.ts);
 * the canvas itself stays aria-hidden. The list sits after the top bar in the
 * document, so Tab meets the five places first and then the things in the room.
 */
export function mountKeyboardList(
  container: HTMLElement,
  manifest: Manifest,
  order: readonly string[],
  handlers: KeyboardHandlers,
  signal: AbortSignal,
): HTMLElement {
  const nav = document.createElement('nav');
  nav.className = 'room-keys sr-only';
  nav.setAttribute('aria-label', 'Objects in the room');
  const list = document.createElement('ul');
  nav.appendChild(list);

  for (const id of order) {
    const entry = manifest[id];
    if (!entry || entry.kind === 'none') continue;
    const li = document.createElement('li');
    let el: HTMLElement;
    if (entry.kind === 'link' && entry.href) {
      const a = document.createElement('a');
      a.href = entry.href;
      a.rel = 'noopener';
      el = a;
    } else {
      const b = document.createElement('button');
      b.type = 'button';
      el = b;
    }
    el.textContent = entry.label;
    el.dataset.prop = id;
    el.addEventListener('focus', () => handlers.focus(id), { signal });
    el.addEventListener(
      'click',
      (e) => {
        if (el instanceof HTMLButtonElement) e.preventDefault();
        handlers.select(id, e);
      },
      { signal },
    );
    li.appendChild(el);
    list.appendChild(li);
  }
  nav.addEventListener(
    'focusout',
    (e) => {
      if (!(e.relatedTarget instanceof Node) || !nav.contains(e.relatedTarget)) handlers.blur();
    },
    { signal },
  );

  const bar = container.querySelector(':scope > .bar');
  if (bar) bar.after(nav);
  else container.prepend(nav);
  return nav;
}
