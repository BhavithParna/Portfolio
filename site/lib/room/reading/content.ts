import { projects, shelveProjects, type Project } from "@/lib/projects";
import { manifest as defaultManifest, type Manifest } from "@/lib/room/manifest";
import { ABOUT, CONTACT, OWNER, projectUrl } from "@/lib/room/site";

/**
 * What each readable object says, as a short run of typographic blocks. The same document is set
 * on a book's pages, the CV's paper, a screen or a card standing beside the object
 * (reading/layout.ts), and read out whole to assistive technology (components/room/Sheet.tsx).
 *
 * Owner's rule: no kicker lines or small-caps meta rows under headings. The year and role fold
 * into one quiet line where they are needed; everything else is prose.
 */

export type Block =
  | { t: "title"; text: string }
  /** One quiet italic line under a title (role and year), never more. */
  | { t: "line"; text: string }
  | { t: "para"; text: string; lead?: boolean }
  | { t: "bullets"; items: string[] }
  | { t: "image"; src: string; w: number; h: number; alt: string }
  | { t: "links"; items: { label: string; value: string; href: string }[] }
  | { t: "redact"; widths: number[] }
  /** Column or page break. `soft`: only where a view has two columns (a spread, a wide screen). */
  | { t: "break"; soft?: boolean };

export interface ReadDoc {
  id: string;
  title: string;
  blocks: Block[];
  /** A small link set at the foot of the last page (the project's full page). */
  link?: { label: string; href: string };
}

/** Photographs that belong to a project (public/images/about). */
const PROJECT_IMAGES: Record<string, { src: string; w: number; h: number; alt: string }> = {
  "bci-drone-controller": {
    src: "/images/about/bci-headset.webp",
    w: 675,
    h: 1200,
    alt: "A 3D-printed EEG headset frame with an OpenBCI board wired to it",
  },
  "smart-helmet": {
    src: "/images/about/smart-helmet.webp",
    w: 1200,
    h: 900,
    alt: "Bhavith wearing a helmet with sensor boards and wiring mounted on the side",
  },
  "visual-reaction-timer": {
    src: "/images/about/reaction-timer.webp",
    w: 675,
    h: 1200,
    alt: "Hands holding a clear box with a lit LCD reading Trial 2 of 10",
  },
};

const shelved = shelveProjects(projects);

function sentenceList(items: readonly string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** "Internship, Feb 2026 – Present": the one quiet line. */
function roleLine(p: Project): string {
  return [p.context, p.dates].filter(Boolean).join(", ");
}

export function projectDoc(p: Project, id = p.slug): ReadDoc {
  const no = shelved.find((s) => s.project.slug === p.slug)?.number;
  const title = no ? `${p.title}` : p.title;
  const image = PROJECT_IMAGES[p.slug];
  if (p.classified) {
    return {
      id,
      title,
      blocks: [
        { t: "title", text: title },
        { t: "line", text: roleLine(p) },
        { t: "break", soft: true },
        { t: "para", text: p.summary, lead: true },
        { t: "redact", widths: [100, 92, 97, 64, 0, 100, 88, 41, 0, 96, 72] },
      ],
    };
  }
  const blocks: Block[] = [
    { t: "title", text: title },
    { t: "line", text: roleLine(p) },
  ];
  if (p.award) blocks.push({ t: "para", text: `${p.award}.` });
  if (image) blocks.push({ t: "image", ...image });
  blocks.push({ t: "break", soft: true });
  blocks.push({ t: "para", text: p.summary, lead: true });
  if (p.bullets.length) blocks.push({ t: "bullets", items: p.bullets });
  if (p.tags.length) blocks.push({ t: "para", text: `Made with ${sentenceList(p.tags)}.` });
  return { id, title, blocks, link: { label: "The full page", href: projectUrl(p.slug) } };
}

function aboutDoc(id: string): ReadDoc {
  return {
    id,
    title: OWNER,
    blocks: [
      { t: "title", text: OWNER },
      { t: "line", text: "Biomedical engineer, Hyderabad" },
      { t: "para", text: ABOUT.lead, lead: true },
      { t: "para", text: ABOUT.facts.map(([k, v]) => `${k}: ${v}.`).join(" ") },
    ],
  };
}

function contactDoc(id: string): ReadDoc {
  return {
    id,
    title: "Write to me",
    blocks: [
      { t: "title", text: "Write to me" },
      { t: "para", text: "Open to opportunities, collaborations and good problems. Email is quickest.", lead: true },
      { t: "links", items: CONTACT.map((c) => ({ label: c.label, value: c.value, href: c.href })) },
    ],
  };
}

function cvDoc(id: string): ReadDoc {
  const intern = projects.filter((p) => /intern/i.test(p.context));
  const built = projects.filter((p) => !p.classified && !p.companionOf && !/intern/i.test(p.context));
  const awards = projects.filter((p) => p.award).map((p) => p.award!);
  return {
    id,
    title: "Curriculum vitae",
    blocks: [
      { t: "title", text: OWNER },
      { t: "line", text: "Biomedical engineer, Hyderabad. Open to opportunities." },
      {
        t: "para",
        text: "B.Tech in Biomedical Engineering at B.V. Raju Institute of Technology, class of 2027. Building where people meet machines: brain-computer interfaces, wearables and the instruments around them.",
        lead: true,
      },
      { t: "bullets", items: intern.map((p) => `${p.title}. ${p.context}, ${p.dates}.`) },
      { t: "para", text: `Also built: ${built.map((p) => p.title).join("; ")}.` },
      ...(awards.length ? [{ t: "para" as const, text: `Recognition: ${awards.join("; ")}.` }] : []),
      { t: "para", text: `${CONTACT[0].value} · ${CONTACT[1].value}` },
    ],
  };
}

/** The document an object opens, or null when it has nothing to read (toys, the TV). */
export function docFor(propId: string, m: Manifest = defaultManifest): ReadDoc | null {
  const entry = m[propId];
  if (!entry || entry.kind === "toy" || entry.kind === "none" || entry.sheet === false) return null;
  const project = entry.projectSlug ? projects.find((p) => p.slug === entry.projectSlug) : undefined;
  if (project) return projectDoc(project, propId);
  if (entry.kind === "contact") return contactDoc(propId);
  if (propId === "cv_clipboard") return cvDoc(propId);
  if (entry.note) {
    const body = entry.note.body.length ? entry.note.body : [entry.label];
    return {
      id: propId,
      title: entry.note.title,
      blocks: [
        { t: "title", text: entry.note.title },
        ...body.map((text, i) => ({ t: "para" as const, text, lead: i === 0 })),
      ],
      link: entry.note.link,
    };
  }
  return aboutDoc(propId);
}

/**
 * What a prop without a surface of its own shows (reading.ts): a short note set beside it, with a
 * photograph print where the project has one, or, for a single line, just that line by the object.
 * Built from the same copy as docFor, only fewer blocks of it.
 */
export type PropNote =
  | { kind: "note"; doc: ReadDoc; image?: { src: string; w: number; h: number; alt: string } }
  | { kind: "caption"; line: string; title: string; link?: { label: string; href: string } };

/** Luca's own line, as the portfolio's Luca page has it. */
const LUCA_LINE = "Luca, the greatest dog to ever exist.";

export function noteFor(propId: string, m: Manifest = defaultManifest): PropNote | null {
  const entry = m[propId];
  const full = docFor(propId, m);
  if (!entry || !full) return null;
  const project = entry.projectSlug ? projects.find((p) => p.slug === entry.projectSlug) : undefined;
  if (project) {
    const blocks: Block[] = [
      { t: "title", text: project.title },
      { t: "para", text: project.summary },
    ];
    if (project.classified) blocks.push({ t: "redact", widths: [100, 86, 64] });
    return {
      kind: "note",
      doc: {
        id: propId,
        title: project.title,
        blocks,
        link: project.classified ? undefined : { label: "The full page", href: projectUrl(project.slug) },
      },
      image: project.classified ? undefined : PROJECT_IMAGES[project.slug],
    };
  }
  if (entry.kind === "contact") {
    const links = full.blocks.find((b) => b.t === "links");
    return {
      kind: "note",
      doc: { id: propId, title: full.title, blocks: [{ t: "title", text: full.title }, ...(links ? [links] : [])] },
    };
  }
  if (/^luca_/.test(propId)) {
    const title = entry.note?.title ?? "Luca";
    return {
      kind: "note",
      doc: {
        id: propId,
        title,
        blocks: [
          { t: "title", text: title },
          { t: "para", text: LUCA_LINE },
        ],
        link: entry.note?.link,
      },
    };
  }
  if (entry.note) {
    const line = entry.note.body[0] ?? entry.label;
    return { kind: "caption", line, title: entry.note.title, link: entry.note.link };
  }
  // the framed photo: who he is, in his own opening lines
  return {
    kind: "note",
    doc: {
      id: propId,
      title: OWNER,
      blocks: [
        { t: "title", text: OWNER },
        { t: "para", text: ABOUT.lead },
      ],
    },
  };
}
