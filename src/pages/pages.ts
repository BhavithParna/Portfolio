import { projects, shelveProjects } from '../lib/projects';
import { ABOUT, CONTACT, OWNER, SKY_CREDIT } from '../lib/site';
import { manifest, type Zone } from '../room/manifest';

/**
 * Pages: the plain semantic text view of the room (DECISIONS 2026-11-17).
 * Also the no-WebGL and reduced-motion fallback. Functional only; styling is
 * another task. Imports nothing from three.
 */

export interface PagesOptions {
  /** Why the visitor is seeing Pages (e.g. the capability gate's reasons). */
  note?: string;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string, attrs: Record<string, string> = {}): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  return node;
}

function section(id: string, title: string): HTMLElement {
  const s = el('section', undefined, { id, 'aria-labelledby': `${id}-title` });
  s.appendChild(el('h2', title, { id: `${id}-title` }));
  return s;
}

function zoneObjects(zone: Zone): HTMLElement | null {
  const items = Object.values(manifest).filter((e) => e.zone === zone && e.kind !== 'none');
  if (!items.length) return null;
  const ul = el('ul');
  for (const e of items) {
    const li = el('li');
    if (e.kind === 'link' && e.href) li.appendChild(el('a', e.label, { href: e.href }));
    else li.textContent = e.label;
    ul.appendChild(li);
  }
  return ul;
}

export function mountPages(container: HTMLElement, opts: PagesOptions = {}): { dispose(): void } {
  const main = el('main', undefined, { class: 'pages', id: 'pages' });

  const header = el('header');
  const h1 = el('h1', undefined, { class: 'echo pages-name' });
  h1.append(el('span', OWNER, { class: 'echo-back', 'aria-hidden': 'true' }), el('span', OWNER));
  header.appendChild(h1);
  header.appendChild(el('p', ABOUT.lead, { class: 'pages-lead' }));
  const nav = el('nav', undefined, { 'aria-label': 'Sections' });
  const navList = el('ul');
  for (const [href, label] of [
    ['#projects', 'Workshop'],
    ['#about', 'About'],
    ['#library', 'Library'],
    ['#contact', 'Contact'],
  ] as const) {
    const li = el('li');
    li.appendChild(el('a', label, { href }));
    navList.appendChild(li);
  }
  nav.appendChild(navList);
  header.appendChild(nav);
  if (opts.note) header.appendChild(el('p', opts.note, { class: 'pages-note' }));
  main.appendChild(header);

  // Projects (the workshop)
  const projectsSection = section('projects', 'Projects');
  const shelved = shelveProjects(projects);
  for (const s of shelved) {
    const p = s.project;
    const article = el('article', undefined, { id: `project-${p.slug}` });
    article.appendChild(el('span', `${s.number}${s.volume ? ` · ${s.volume}` : ''}`, { class: 'pages-no', 'aria-hidden': 'true' }));
    article.appendChild(el('h3', p.title));
    article.appendChild(el('p', `${p.context} · ${p.dates}`, { class: 'pages-meta' }));
    if (p.award) article.appendChild(el('p', p.award, { class: 'pages-award' }));
    article.appendChild(el('p', p.summary, { class: 'pages-summary' }));
    if (p.bullets.length) {
      const ul = el('ul');
      for (const b of p.bullets) ul.appendChild(el('li', b));
      article.appendChild(ul);
    }
    if (p.tags.length) article.appendChild(el('p', p.tags.join('  /  '), { class: 'pages-meta pages-tags' }));
    if (s.companion) {
      const rel = el('p', 'Companion: ');
      rel.appendChild(el('a', s.companion.title, { href: `#project-${s.companion.slug}` }));
      article.appendChild(rel);
    }
    projectsSection.appendChild(article);
  }
  main.appendChild(projectsSection);

  const about = section('about', 'About');
  about.appendChild(el('p', ABOUT.definition, { class: 'pages-summary' }));
  about.appendChild(zoneObjects('about') ?? el('p', 'Nothing here yet.'));
  main.appendChild(about);

  const library = section('library', 'Library');
  library.appendChild(zoneObjects('library') ?? el('p', 'Nothing on the shelf yet.'));
  main.appendChild(library);

  const contact = section('contact', 'Contact');
  const contactList = el('ul');
  for (const c of CONTACT) {
    const li = el('li', `${c.label}: `);
    const a = el('a', c.value, { href: c.href });
    if (!c.href.startsWith('mailto:')) a.rel = 'noopener';
    li.appendChild(a);
    contactList.appendChild(li);
  }
  contact.appendChild(contactList);
  main.appendChild(contact);

  const footer = el('footer');
  const credit = el('p', 'Sky photo: ');
  credit.appendChild(el('a', SKY_CREDIT.author, { href: SKY_CREDIT.href, rel: 'noopener' }));
  credit.append(` on ${SKY_CREDIT.source}`);
  footer.appendChild(credit);
  main.appendChild(footer);

  container.appendChild(main);
  return {
    dispose() {
      main.remove();
    },
  };
}
