import gsap from 'gsap';
import { projects, shelveProjects, type Project } from '../../lib/projects';
import { ABOUT, CONTACT, OWNER, projectUrl } from '../../lib/site';
import type { RoomEvents } from '../engine/events';
import type { Manifest, ManifestEntry } from '../manifest';
import { echo, h } from './dom';

/**
 * The sheet: a printed page that lies over the room when an object is chosen.
 * Project objects read from lib/projects.ts; the framed photo is About; the
 * envelope is Contact; everything else shows its short note.
 */
export function mountPanelHost(
  container: HTMLElement,
  events: RoomEvents,
  manifest: Manifest,
  onClose: () => void,
): () => void {
  const sheet = h('aside', { class: 'sheet', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'sheet-title' });
  sheet.hidden = true;
  container.appendChild(sheet);
  const shelved = shelveProjects(projects);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let lastFocus: Element | null = null;

  const foot = (link?: { label: string; href: string }) => {
    const back = h('button', { type: 'button' }, 'Back · Esc');
    back.addEventListener('click', onClose);
    return h(
      'div',
      { class: 'sheet-foot' },
      link ? h('a', { href: link.href, target: '_blank', rel: 'noopener' }, link.label) : h('span'),
      back,
    );
  };

  const title = (text: string) => {
    const t = echo('h2', 'sheet-title', text);
    t.id = 'sheet-title';
    t.tabIndex = -1;
    return t;
  };

  const meta = (left: string, right: string) => h('p', { class: 'sheet-meta' }, h('span', {}, left), h('span', {}, right));

  function projectSheet(p: Project): Node[] {
    const s = shelved.find((x) => x.project.slug === p.slug);
    const body = h('div', { class: 'sheet-scroll' });
    body.append(h('span', { class: 'sheet-no', 'aria-hidden': 'true' }, s ? s.number : ''), title(p.title));
    body.append(meta(p.context, p.dates));
    if (p.classified) {
      body.append(h('p', { class: 'sheet-summary' }, p.summary));
      const bars = h('div', { class: 'sheet-redact', 'aria-hidden': 'true' });
      for (const w of [100, 92, 97, 64, 0, 100, 88, 41]) {
        const bar = h('i');
        bar.style.width = `${w}%`;
        if (!w) bar.style.visibility = 'hidden';
        bars.append(bar);
      }
      body.append(bars);
      return [body, foot()];
    }
    if (p.award) body.append(h('p', { class: 'sheet-award' }, p.award));
    body.append(h('p', { class: 'sheet-summary' }, p.summary));
    if (p.bullets.length) body.append(h('ul', { class: 'sheet-rows' }, ...p.bullets.map((b) => h('li', {}, h('span', {}, b)))));
    if (p.tags.length) body.append(h('p', { class: 'sheet-tags' }, p.tags.join('  /  ')));
    return [body, foot({ label: 'The full page', href: projectUrl(p.slug) })];
  }

  function aboutSheet(): Node[] {
    const body = h('div', { class: 'sheet-scroll' });
    body.append(title(OWNER), meta('Biomedical engineer', 'Hyderabad'));
    body.append(h('p', { class: 'sheet-summary' }, ABOUT.lead), h('p', { class: 'sheet-summary' }, ABOUT.definition));
    body.append(h('dl', { class: 'sheet-facts' }, ...ABOUT.facts.map(([k, v]) => h('div', {}, h('dt', {}, k), h('dd', {}, v)))));
    return [body, foot()];
  }

  function contactSheet(): Node[] {
    const body = h('div', { class: 'sheet-scroll' });
    body.append(title('Write to me'), meta('Contact', 'Open to opportunities'));
    body.append(
      h(
        'ul',
        { class: 'sheet-links' },
        ...CONTACT.map((c) =>
          h(
            'li',
            {},
            h(
              'a',
              c.href.startsWith('mailto:') ? { href: c.href } : { href: c.href, target: '_blank', rel: 'noopener' },
              c.label,
              h('span', {}, c.value),
            ),
          ),
        ),
      ),
    );
    return [body, foot()];
  }

  function noteSheet(entry: ManifestEntry): Node[] {
    const note = entry.note ?? { title: entry.label, body: [] };
    const body = h('div', { class: 'sheet-scroll' });
    body.append(title(note.title));
    body.append(meta(entry.label, entry.zone));
    for (const line of note.body) body.append(h('p', { class: 'sheet-summary' }, line));
    return [body, foot(note.link)];
  }

  let hide = (): void => undefined;
  const show = (propId: string) => {
    const entry = manifest[propId];
    if (!entry || entry.kind === 'toy' || entry.kind === 'none') return;
    if (entry.sheet === false) {
      // nothing to read here (the TV): whatever was open goes
      hide();
      return;
    }
    const project = entry.projectSlug ? projects.find((p) => p.slug === entry.projectSlug) : undefined;
    const parts = project
      ? projectSheet(project)
      : entry.kind === 'contact'
        ? contactSheet()
        : entry.note
          ? noteSheet(entry)
          : aboutSheet();
    const wasOpen = !sheet.hidden;
    if (!wasOpen) lastFocus = document.activeElement;
    sheet.replaceChildren(h('div', { class: 'sheet-frame', 'aria-hidden': 'true' }), ...parts);
    sheet.dataset.prop = propId;
    sheet.hidden = false;
    container.dataset.sheet = '1';
    gsap.killTweensOf(sheet);
    if (!reduced) {
      gsap.fromTo(
        sheet,
        { x: wasOpen ? 14 : 48, opacity: wasOpen ? 0.6 : 0, rotate: wasOpen ? 0 : 0.6 },
        { x: 0, opacity: 1, rotate: 0, duration: wasOpen ? 0.35 : 0.7, ease: 'power3.out', delay: wasOpen ? 0 : 0.25 },
      );
      gsap.from(sheet.querySelectorAll('.sheet-scroll > *'), {
        y: 14,
        opacity: 0,
        duration: 0.6,
        ease: 'power3.out',
        stagger: 0.045,
        delay: wasOpen ? 0.05 : 0.4,
      });
    }
    sheet.querySelector<HTMLElement>('#sheet-title')?.focus({ preventScroll: true });
  };

  hide = () => {
    if (sheet.hidden) return;
    delete container.dataset.sheet;
    delete sheet.dataset.prop;
    gsap.killTweensOf(sheet);
    const done = () => {
      sheet.hidden = true;
      gsap.set(sheet, { clearProps: 'all' });
    };
    if (reduced) done();
    else gsap.to(sheet, { x: 36, opacity: 0, duration: 0.3, ease: 'power2.in', onComplete: done });
    // hand focus back to where it came from, unless the visitor has already moved it elsewhere
    const active = document.activeElement;
    const adrift = !active || active === document.body || sheet.contains(active);
    if (adrift && lastFocus instanceof HTMLElement && lastFocus.isConnected) lastFocus.focus({ preventScroll: true });
    lastFocus = null;
  };

  // 'close': the open prop was closed (the camera goes back to where the visitor was, which
  // is not always home)
  const offs = [events.on('select', show), events.on('home', hide), events.on('close', hide)];

  return () => {
    for (const off of offs) off();
    gsap.killTweensOf(sheet);
    sheet.remove();
  };
}
