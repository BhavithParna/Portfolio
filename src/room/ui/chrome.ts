import { projects } from '../../lib/projects';
import { OWNER, SKY_CREDIT } from '../../lib/site';
import type { RoomHandle } from '../engine/engine';
import { QUALITY_TIERS } from '../engine/quality';
import type { Manifest, Zone } from '../manifest';
import { h } from './dom';

const NAV: ReadonlyArray<[Zone, string]> = [
  ['home', 'Home'],
  ['about', 'About'],
  ['library', 'Library'],
  ['workshop', 'Workshop'],
  ['contact', 'Contact'],
];

/** How far the label sits from the pointer, and from a keyboard-focused object's box. */
const LABEL_DX = 18;
const LABEL_DY = 20;
const MARK_PAD = 7;
/** The hint leaves by itself after this long on screen, learned or not. */
const HINT_SECONDS = 26;

/**
 * Top bar, the object label, the keyboard focus mark, the quiet foot controls and the
 * first-visit hint.
 *
 * First ten seconds (T-604), with no tutorial: on coming in, one soft glint runs across the
 * objects (handle.attract) and a single mono line appears at the foot. Moving the pointer does
 * the rest: an object under it lifts, the cursor becomes a hand, and its name with what it opens
 * appears beside the pointer. Each half of the hint fades once the visitor has done it (a drag,
 * a first object opened). Tab marks objects in the scene with corner ticks and the same label.
 */
export function mountChrome(container: HTMLElement, handle: RoomHandle, manifest: Manifest): () => void {
  const events = handle.events;

  // top bar: name left, mono caps links right
  const name = h('button', { type: 'button', class: 'bar-name echo', 'aria-label': OWNER },
    h('span', { class: 'echo-back', 'aria-hidden': 'true' }, OWNER), h('span', {}, OWNER));
  name.addEventListener('click', () => void handle.home());
  const nav = h('nav', { class: 'bar-nav', 'aria-label': 'Places in the room' });
  const links = new Map<Zone, HTMLButtonElement>();
  for (const [zone, label] of NAV) {
    const b = h('button', { type: 'button', class: 'bar-link' }, label);
    b.addEventListener('click', () => void handle.flyToZone(zone));
    links.set(zone, b);
    nav.append(b);
  }
  const bar = h('header', { class: 'bar' }, name, nav);
  const setZone = (zone: Zone) => {
    for (const [z, b] of links) b.setAttribute('aria-current', String(z === zone));
  };
  setZone('home');

  // object label: beside the pointer, or beside a keyboard-focused object
  const capName = h('div', { class: 'caption-name' });
  const capSub = h('div', { class: 'caption-sub' });
  const caption = h('div', { class: 'caption', 'aria-hidden': 'true' }, capName, capSub);
  // keyboard focus mark: four corner ticks around the object
  const mark = h('div', { class: 'focus-mark', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'));
  const pointer = { x: 0, y: 0, known: false };
  let hovered: string | null = null;
  let focused: string | null = null;
  /** Which input the label follows. */
  let mode: 'pointer' | 'keys' = 'pointer';
  let capW = 0;
  let capH = 0;

  const placeLabel = () => {
    if (caption.dataset.on !== '1') return;
    const W = container.clientWidth;
    const H = container.clientHeight;
    let x: number;
    let y: number;
    const box = mode === 'keys' && hovered ? handle.screenBox(hovered) : null;
    if (box) {
      // to the right of the object, top aligned; to the left when there is no room
      x = box.x1 + MARK_PAD + 14;
      if (x + capW > W - 16) x = box.x0 - MARK_PAD - 14 - capW;
      y = box.y0 - MARK_PAD;
    } else if (pointer.known) {
      x = pointer.x + LABEL_DX;
      if (x + capW > W - 16) x = pointer.x - LABEL_DX - capW;
      y = pointer.y + LABEL_DY;
      // above the pointer near the bottom edge, clear of the foot controls and the hint
      if (y + capH > H - 60) y = pointer.y - LABEL_DY - capH;
    } else {
      x = 28;
      y = H - capH - 28;
    }
    x = Math.max(16, Math.min(W - capW - 16, x));
    y = Math.max(76, Math.min(H - capH - 16, y));
    caption.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`;
  };

  const placeMark = () => {
    const box = focused && !container.dataset.sheet ? handle.screenBox(focused) : null;
    if (!box) {
      mark.dataset.on = '0';
      return;
    }
    const W = container.clientWidth;
    const H = container.clientHeight;
    const x0 = Math.max(8, box.x0 - MARK_PAD);
    const y0 = Math.max(8, box.y0 - MARK_PAD);
    const x1 = Math.min(W - 8, box.x1 + MARK_PAD);
    const y1 = Math.min(H - 8, box.y1 + MARK_PAD);
    if (x1 - x0 < 12 || y1 - y0 < 12) {
      mark.dataset.on = '0';
      return;
    }
    mark.dataset.on = '1';
    mark.style.transform = `translate3d(${Math.round(x0)}px, ${Math.round(y0)}px, 0)`;
    mark.style.width = `${Math.round(x1 - x0)}px`;
    mark.style.height = `${Math.round(y1 - y0)}px`;
  };

  const showCaption = (propId: string | null) => {
    hovered = propId;
    const entry = propId ? manifest[propId] : undefined;
    if (!entry || container.dataset.sheet) {
      caption.dataset.on = '0';
      return;
    }
    capName.textContent = entry.label;
    const project = entry.projectSlug ? projects.find((p) => p.slug === entry.projectSlug) : undefined;
    capSub.replaceChildren();
    // a project book is named by its title already: say what it is instead
    if (project && project.title === entry.label) capSub.append(project.context, ' ', h('b', {}, '· open'));
    else if (project) capSub.append(project.title, ' ', h('b', {}, '· open'));
    else if (entry.hint && entry.kind !== 'toy') capSub.append(h('b', {}, entry.hint));
    else if (entry.kind === 'toy') capSub.append(h('b', {}, entry.hint ?? 'Try it'));
    else if (entry.kind === 'contact') capSub.append('Contact ', h('b', {}, '· open'));
    else if (entry.kind !== 'none') {
      // a note titled like the object itself would only say the name twice
      const title = entry.note?.title ?? 'About';
      if (title.toLowerCase() === entry.label.toLowerCase()) capSub.append(h('b', {}, 'Open'));
      else capSub.append(title, ' ', h('b', {}, '· open'));
    }
    capW = caption.offsetWidth;
    capH = caption.offsetHeight;
    caption.dataset.on = '1';
    placeLabel();
  };

  const onPointerMove = (e: PointerEvent) => {
    const rect = container.getBoundingClientRect();
    pointer.x = e.clientX - rect.left;
    pointer.y = e.clientY - rect.top;
    pointer.known = true;
    mode = 'pointer';
    placeLabel();
  };
  container.addEventListener('pointermove', onPointerMove);

  // foot
  const quality = h('button', { type: 'button' });
  const paintQuality = () => {
    quality.textContent = `Detail: ${handle.quality().tier}`;
  };
  paintQuality();
  quality.addEventListener('click', () => {
    const i = QUALITY_TIERS.indexOf(handle.quality().tier);
    handle.setQuality(QUALITY_TIERS[(i + 1) % QUALITY_TIERS.length]!);
    paintQuality();
  });
  // sound switch: a toggle button; the visible text states the current state, aria-pressed carries it
  const sound = h('button', { type: 'button', class: 'sound-switch', 'aria-label': 'Sound' });
  const paintSound = () => {
    const on = handle.audio.state.enabled;
    sound.textContent = `Sound: ${on ? 'on' : 'off'}`;
    sound.setAttribute('aria-pressed', String(on));
  };
  paintSound();
  sound.addEventListener('click', () => handle.audio.setEnabled(!handle.audio.state.enabled));
  const offSound = handle.audio.onChange(paintSound);
  const credit = h('a', { href: SKY_CREDIT.href, target: '_blank', rel: 'noopener' }, `Sky: ${SKY_CREDIT.author}, ${SKY_CREDIT.source}`);
  const foot = h('div', { class: 'foot' }, sound, h('i'), quality, h('i'), credit);

  // hint: one quiet line, shown once the room is entered. Each half fades when the visitor has
  // done what it says; the line leaves when both are done, or after HINT_SECONDS.
  const hintLook = h('span', {}, 'Drag to look around');
  const hintOpen = h('span', {}, 'everything here opens');
  const hint = h('div', { class: 'hint', 'aria-hidden': 'true' }, hintLook, h('i', {}, '·'), hintOpen);
  let hintTimer = 0;
  let hintOver = false;
  const hideHint = () => {
    hintOver = true;
    hint.dataset.on = '0';
    window.clearTimeout(hintTimer);
  };
  const learned = (part: HTMLElement) => {
    if (part.dataset.done) return;
    part.dataset.done = '1';
    if (hintLook.dataset.done && hintOpen.dataset.done) hideHint();
    else hint.dataset.half = '1';
  };
  const armHint = () => {
    window.clearTimeout(hintTimer);
    hintTimer = window.setTimeout(() => {
      handle.attract();
      hintTimer = window.setTimeout(() => {
        if (hintOver) return;
        hint.dataset.on = '1';
        hintTimer = window.setTimeout(hideHint, HINT_SECONDS * 1000);
      }, 1000);
    }, 1200);
  };
  /** A keyboard visitor has found Tab already; what is left to say is how to open and get back. */
  const keyboardHint = () => {
    if (hintOver || hint.dataset.keys) return;
    hint.dataset.keys = '1';
    hintLook.textContent = 'Enter opens';
    hintOpen.textContent = 'Esc steps back';
  };

  container.append(bar, caption, mark, foot, hint);

  // the mark and a keyboard-anchored label follow the object while the camera moves
  const offFrame = handle.onFrame(() => {
    if (focused) placeMark();
    if (mode === 'keys' && hovered) placeLabel();
  });

  const offs = [
    events.on('hover', showCaption),
    events.on('focus', (propId) => {
      focused = propId;
      if (propId) {
        mode = 'keys';
        keyboardHint();
      }
      placeMark();
      placeLabel();
    }),
    events.on('select', (propId) => {
      caption.dataset.on = '0';
      if (hint.dataset.keys) learned(hintLook);
      // a toy (the lamp) answers in place; "opens" is learned when something opens
      if (manifest[propId] && manifest[propId]!.kind !== 'toy') learned(hintOpen);
    }),
    events.on('drag', () => learned(hintLook)),
    events.on('frame', ({ propId }) => {
      const z = propId ? manifest[propId]?.zone : undefined;
      if (z) setZone(z);
    }),
    events.on('zone', ({ zone }) => setZone(zone as Zone)),
    events.on('close', () => {
      if (hint.dataset.keys) learned(hintOpen);
      placeMark();
    }),
    events.on('home', () => setZone('home')),
    events.on('quality', paintQuality),
  ];

  return Object.assign(
    () => {
      for (const off of offs) off();
      offSound();
      offFrame();
      container.removeEventListener('pointermove', onPointerMove);
      window.clearTimeout(hintTimer);
      bar.remove();
      caption.remove();
      mark.remove();
      foot.remove();
      hint.remove();
    },
    { armHint },
  );
}
