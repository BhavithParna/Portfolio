import { projects } from "@/lib/projects";

/* The 19 channels. Projects come straight from lib/projects.ts, in file order; the personal ones follow. */

export type Kind = "project" | "scrambled" | "music" | "luca" | "horror" | "stare" | "backrooms";

/** a picture for the glass; `x`,`y` (0..1) is the point the crop keeps in view */
export type Pic = { src: string; x?: number; y?: number };

export type Channel = {
  slug: string;
  title: string;
  kind: Kind;
  thumb: string;
  pics: Pic[];
  dates?: string;
  lead?: string;
  body?: string[];
  award?: string;
};

const DIR = "/images/index/";
const still = (slug: string): Pic => ({ src: `${DIR}${slug}.webp` });
const thumb = (slug: string) => `${DIR}t/${slug}.webp`;
const luca = (id: string, x = 0.5, y = 0.5): Pic => ({ src: `/images/luca/f/${id}.webp`, x, y });

const PHOTO_AT: Record<string, { x?: number; y?: number }> = {
  "bci-drone-controller": { y: 0.42 },
  "visual-reaction-timer": { y: 0.36 },
  "smart-helmet": { y: 0.4 },
};

const work: Channel[] = projects.map((p) => {
  const photos = (p.log?.photos ?? []).map((ph) => ({ src: ph.src, ...PHOTO_AT[p.slug] }));
  // the drone is the project; the headset photo follows it
  const pics =
    p.slug === "bci-drone-controller" ? [still(p.slug), ...photos] : photos.length ? photos : [still(p.slug)];
  return {
    slug: p.slug,
    title: p.title,
    kind: p.classified ? "scrambled" : "project",
    thumb: thumb(p.slug),
    pics: p.classified ? [] : pics,
    dates: p.classified ? undefined : p.dates,
    lead: p.log?.what ?? p.summary,
    body: p.log?.built ? [p.log.built] : p.bullets,
    award: p.log?.built?.includes("Award") || p.log?.what.includes("finalist") ? undefined : p.award,
  };
});

const life: Channel[] = [
  { slug: "reading", title: "Reading", kind: "backrooms", thumb: thumb("reading"), pics: [still("reading")] },
  { slug: "music", title: "The Soundtrack", kind: "music", thumb: thumb("music"), pics: [still("music")] },
  {
    slug: "luca",
    title: "Luca",
    kind: "luca",
    thumb: thumb("luca"),
    pics: [
      luca("056", 0.6, 0.4),
      luca("019", 0.5, 0.35),
      luca("094"),
      luca("028", 0.3),
      luca("104"),
      luca("041", 0.45),
    ],
  },
  {
    slug: "horror",
    title: "Horror",
    kind: "horror",
    thumb: thumb("horror"),
    pics: [{ src: "/images/index/horror.webp" }],
  },
  { slug: "stare", title: "Something to Stare At", kind: "stare", thumb: thumb("stare"), pics: [] },
  { slug: "recipes", title: "Recipes", kind: "backrooms", thumb: thumb("recipes"), pics: [still("recipes")] },
  { slug: "food", title: "Food", kind: "backrooms", thumb: thumb("food"), pics: [still("food")] },
  { slug: "coffee", title: "Coffee", kind: "backrooms", thumb: thumb("coffee"), pics: [still("coffee")] },
];

export const channels: Channel[] = [...work, ...life];
export const PROJECT_COUNT = work.length;
