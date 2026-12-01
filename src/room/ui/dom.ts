/** Tiny DOM helpers shared by the overlay UI. */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: Array<Node | string | null | undefined>
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') node.className = v;
    else node.setAttribute(k, v);
  }
  for (const c of children) if (c != null) node.append(c);
  return node;
}

/** Display text with the offset outline echo. Both copies share a grid cell, so they wrap alike. */
export function echo<K extends 'h1' | 'h2' | 'p'>(tag: K, cls: string, text: string): HTMLElementTagNameMap[K] {
  const back = h('span', { class: 'echo-back', 'aria-hidden': 'true' }, text);
  const front = h('span', {}, text);
  return h(tag, { class: `echo ${cls}` }, back, front);
}
