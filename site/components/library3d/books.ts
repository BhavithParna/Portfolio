import { projects, shelveProjects, type Project } from "@/lib/projects";

/*
  Every book on the library wall that does something.

  Projects: one per project in lib/projects.ts, in file order, bound like the room's books
  (room-src/lib/prints.py BOOKS: same cloth, ink and size per slug), so a book here is the same
  book as on the room's shelf. Clicking one opens it in place and you read the project inside.

  Life: the old Library's second shelf, with its old behaviours (components/ScreamGate.tsx):
  Luca opens his page, Horror plays the scare, and every other one drops you in a level of the
  Backrooms and brings you back. BrainEngine, the classified project, opens the Neon Maze.
*/

export type Ink = "light" | "dark" | "ember";
export type Act =
  | { kind: "read"; project: Project }
  | { kind: "go"; href: string }
  | { kind: "scream" }
  | { kind: "liminal"; room?: "neon" };

export type BookSpec = {
  slug: string;
  title: string;
  cloth: [number, number, number];
  ink: Ink;
  titleInk?: Ink;
  /** Head and tail rules in ember instead of the ink. */
  emberRule?: boolean;
  /** a cloth band across the middle of the spine (the old "Something to Stare At") */
  band?: [number, number, number];
  /** thickness, height, depth in metres */
  t: number;
  h: number;
  d: number;
  /** a companion volume leans on its parent (degrees) */
  lean?: number;
  /** lies flat in a pile instead of standing */
  flat?: boolean;
  act: Act;
};

type Binding = Pick<BookSpec, "cloth" | "ink" | "titleInk" | "emberRule" | "t" | "h" | "d" | "lean">;

const ROOM: Record<string, Binding> = {
  "bci-drone-controller": { cloth: [172, 84, 58], ink: "light", t: 0.046, h: 0.252, d: 0.172 },
  "gamified-rehab-cerebral-palsy": { cloth: [46, 98, 96], ink: "light", t: 0.043, h: 0.238, d: 0.164, emberRule: true },
  "iith-teer-device": { cloth: [190, 146, 58], ink: "dark", t: 0.047, h: 0.258, d: 0.176 },
  teerbench: { cloth: [184, 138, 52], ink: "dark", t: 0.034, h: 0.214, d: 0.146, lean: 8 },
  "smart-helmet": { cloth: [104, 114, 60], ink: "light", t: 0.041, h: 0.242, d: 0.166 },
  "visual-reaction-timer": { cloth: [214, 202, 172], ink: "dark", t: 0.038, h: 0.226, d: 0.158 },
  "applied-signal-processing-bci": { cloth: [86, 120, 154], ink: "light", t: 0.045, h: 0.246, d: 0.17 },
  "hydro-plantation-geotagging": { cloth: [104, 64, 118], ink: "light", t: 0.043, h: 0.239, d: 0.164, emberRule: true },
  zerorisk: { cloth: [50, 74, 122], ink: "light", titleInk: "ember", t: 0.044, h: 0.243, d: 0.166, emberRule: true },
  "emergency-dashboard": { cloth: [122, 46, 64], ink: "light", t: 0.046, h: 0.248, d: 0.17 },
  brainengine: { cloth: [52, 48, 46], ink: "ember", titleInk: "ember", t: 0.048, h: 0.254, d: 0.174, emberRule: true },
};
const SPARE = Object.values(ROOM).filter((b) => !b.lean);

export function projectBooks(): BookSpec[] {
  return shelveProjects(projects).map(({ project: p }, i) => {
    const b = ROOM[p.slug] ?? SPARE[i % SPARE.length];
    return {
      ...b,
      lean: p.companionOf ? b.lean ?? 8 : undefined,
      slug: p.slug,
      title: p.title,
      act: p.classified ? { kind: "liminal", room: "neon" } : { kind: "read", project: p },
    };
  });
}

/* The old Library's "beyond the lab" shelf (cloth colours from it, sizes in the room's scale). */
export function lifeBooks(): BookSpec[] {
  const s = (px: number) => px / 1220; // the old CSS books were about 1220 px to the metre
  return [
    { slug: "basketball", title: "Basketball", cloth: [154, 69, 24], ink: "light", t: s(52), h: s(298), d: 0.16, act: { kind: "liminal" } },
    { slug: "reading", title: "Reading", cloth: [44, 90, 48], ink: "light", t: s(46), h: s(284), d: 0.155, act: { kind: "liminal" } },
    { slug: "music", title: "The Soundtrack", cloth: [50, 98, 122], ink: "light", t: s(58), h: s(312), d: 0.17, act: { kind: "liminal" } },
    { slug: "luca", title: "Luca", cloth: [181, 142, 34], ink: "dark", t: s(48), h: s(304), d: 0.165, act: { kind: "go", href: "/luca" } },
    { slug: "horror", title: "Horror", cloth: [102, 22, 20], ink: "light", titleInk: "ember", t: s(52), h: s(298), d: 0.165, act: { kind: "scream" } },
    {
      slug: "stare", title: "Something to Stare At", cloth: [42, 98, 91], band: [126, 64, 41], ink: "light",
      t: s(54), h: s(292), d: 0.16, act: { kind: "liminal" },
    },
    { slug: "recipes", title: "Recipes", cloth: [214, 197, 152], ink: "dark", t: s(52), h: s(300), d: 0.165, act: { kind: "liminal" } },
    // the Kitchen's companion volumes, lying flat beside Recipes
    { slug: "food", title: "Food", cloth: [124, 42, 26], ink: "light", t: 0.036, h: 0.205, d: 0.15, flat: true, act: { kind: "liminal" } },
    { slug: "coffee", title: "Coffee", cloth: [58, 36, 18], ink: "light", t: 0.028, h: 0.185, d: 0.135, flat: true, act: { kind: "liminal" } },
  ];
}

export const INK: Record<Ink, [number, number, number]> = {
  light: [236, 226, 204],
  dark: [58, 42, 30],
  ember: [232, 122, 66],
};
