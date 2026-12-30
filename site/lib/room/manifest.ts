import { projects } from "@/lib/projects";
import { portfolioPage } from "./site";

/**
 * Object <-> content <-> camera-frame mapping. Single source for the room,
 * the keyboard list and the Pages view. Keys are prop ids from the asset
 * contract (glTF extras `prop`), listed in docs/room-spec.md section 4.
 */

export type PropKind = "project" | "about" | "contact" | "link" | "toy" | "none";
export type Zone = "home" | "about" | "library" | "workshop" | "contact";

export const ZONES: readonly Zone[] = ["home", "about", "library", "workshop", "contact"];

export interface Note {
  title: string;
  /** Short lines in the owner's own words (from the Portfolio's About section). */
  body: string[];
  link?: { label: string; href: string };
}

export interface ManifestEntry {
  /** Accessible name; also the keyboard list label (and the hover caption when there is no `action`). */
  label: string;
  /**
   * The hover caption: ONE line, in plain words, saying what a click does ("Read the CV"). No
   * second line, no caps (owner, 2026-12-09). Falls back to `label`.
   */
  action?: string;
  /** The caption while the lamp is off, where it differs (the lamp's own switch). */
  actionDark?: string;
  kind: PropKind;
  /** Slug in lib/projects.ts when kind is 'project'. */
  projectSlug?: string;
  zone: Zone;
  /** Camera frame id in cameras.json; defaults to the prop id. */
  frame?: string;
  /** Destination when kind is 'link'. */
  href?: string;
  /** Sheet content for kind 'about' entries other than the framed photo. */
  note?: Note;
  /** false: choosing it moves the camera but opens no sheet (the TV). */
  sheet?: boolean;
}

export type Manifest = Record<string, ManifestEntry>;

const project = (label: string, projectSlug: string, extra: Partial<ManifestEntry> = {}): ManifestEntry => ({
  label,
  kind: "project",
  projectSlug,
  zone: "workshop",
  ...extra,
});

/** Prop ids of the project books are this plus the project's slug. */
export const BOOK_PROP_PREFIX = "book__";

export const manifest: Manifest = {
  // Workshop: every project is the thing he built.
  eeg_headset: project("EEG headset", "bci-drone-controller", { action: "Look at the EEG headset" }),
  drone: project("Quadcopter", "bci-drone-controller", { action: "Look at the quadcopter" }),
  monitor: project("Monitor, EEG traces", "applied-signal-processing-bci", { action: "Read the EEG traces" }),
  rehab_controller: project("Rehab controller", "gamified-rehab-cerebral-palsy", {
    action: "Look at the rehab controller",
  }),
  teer_device: project("TEER instrument", "iith-teer-device", { action: "Look at the TEER instrument" }),
  laptop: project("Laptop, TeerBench", "teerbench", { action: "Open TeerBench on the laptop" }),
  helmet: project("Smart helmet", "smart-helmet", { action: "Look at the smart helmet" }),
  reaction_timer: project("Reaction timer", "visual-reaction-timer", { action: "Test your reactions" }),
  hydro_rig: project("Pi camera rig", "hydro-plantation-geotagging", { action: "Look at the Pi camera rig" }),
  phone: project("Phone", "zerorisk", { action: "Pick up the phone" }),
  wall_screen: project("Wall screen", "emergency-dashboard", { action: "Read the dashboard" }),
  drawer: project("Locked drawer", "brainengine", { action: "Try the locked drawer" }),

  // Library
  books: {
    label: "Bookshelf",
    action: "Browse the shelf",
    kind: "about",
    zone: "library",
    note: { title: "Library", body: ["Eleven projects, bound and shelved in order. Pull one out and it opens."] },
  },
  // the eleven project books, in lib/projects.ts order: nodes `book__<slug>` (engine/books.ts)
  ...Object.fromEntries(
    projects.map(
      (p) =>
        [
          `${BOOK_PROP_PREFIX}${p.slug}`,
          project(p.title, p.slug, { zone: "library", action: `Pull out ${p.title}` }),
        ] as const,
    ),
  ),
  tv: {
    label: "Television",
    kind: "about",
    zone: "library",
    note: { title: "Horror films", body: ["Horror films"] },
    // clicking it starts the red event (engine/scare.ts); there is nothing to read
    action: "Put the tape on",
    sheet: false,
  },
  // the cassette deck by the TV and its tapes (engine/tape-deck-load.ts, props/tape-deck): added at
  // runtime, not built by room-src/build.py, hence spread in (its manifest check reads two-space keys).
  // The tape module sets each tape's caption to its playlist; the deck's to "Next song" once you are at it.
  ...({
    tape_deck: {
      label: "Cassette deck",
      action: "Look at the cassette deck",
      kind: "about",
      zone: "library",
      sheet: false,
    },
    // the deck's right-hand knob (added at runtime by engine/tape-deck-load.ts): turns the music's level
    tape_volume: { label: "Volume", action: "Volume", kind: "toy", zone: "library" },
    ...Object.fromEntries(
      [1, 2, 3, 4, 5, 6, 7, 8].map(
        (n) => [`tape_${n}`, { label: `Tape ${n}`, action: "Play this tape", kind: "toy", zone: "library" }] as const,
      ),
    ),
  } satisfies Manifest),
  speaker: {
    label: "Speaker",
    action: "Ask about the playlists",
    kind: "about",
    zone: "library",
    note: { title: "Making playlists", body: ["Making playlists"] },
  },

  // About
  photo_frame: { label: "Framed photo", action: "Look at the photo", kind: "about", zone: "about" },
  lego: {
    label: "Lego kaiju, brick-built",
    action: "Look at the Lego kaiju",
    kind: "about",
    zone: "about",
    note: { title: "Lego", body: ["Lego"] },
  },
  mug: {
    label: "Coffee",
    action: "Look at the coffee",
    kind: "about",
    zone: "about",
    note: { title: "Coffee", body: ["Coffee"] },
  },
  basketball: {
    label: "Basketball",
    action: "Bounce the ball",
    kind: "about",
    zone: "about",
    note: { title: "Basketball", body: ["Basketball"] },
  },
  luca_bed: {
    label: "Luca’s bed",
    action: "Say hi to Luca",
    kind: "about",
    zone: "about",
    note: { title: "Luca", body: [], link: { label: "Open Luca’s photo wall", href: portfolioPage("luca") } },
  },
  luca_board: {
    label: "Luca’s pinboard",
    action: "See Luca’s photos",
    kind: "about",
    zone: "about",
    note: { title: "Luca", body: [], link: { label: "Open Luca’s photo wall", href: portfolioPage("luca") } },
  },

  // Contact
  envelope: { label: "Envelope", action: "Write to me", kind: "contact", zone: "contact" },
  cv_clipboard: {
    label: "CV on a clipboard",
    action: "Read the CV",
    kind: "about",
    zone: "contact",
    note: { title: "Curriculum vitae", body: ["The PDF is not here yet."] },
  },

  // Home
  // the pane itself: the camera goes through it to the sky, and the page on to the portfolio (engine/outside.ts)
  window: { label: "Window", action: "Step out to the portfolio", kind: "toy", zone: "home" },
  lamp: {
    label: "Desk lamp",
    action: "Switch the lamp off",
    actionDark: "Switch the lamp on",
    kind: "toy",
    zone: "home",
  },
  clock: { label: "Clock, Hyderabad time", kind: "none", zone: "home" },
};

/** The one-line hover caption: what a click does, else the name. */
export function captionFor(entry: ManifestEntry, dark = false): string {
  return (dark ? entry.actionDark : undefined) ?? entry.action ?? entry.label;
}

export function frameIdFor(propId: string, m: Manifest = manifest): string {
  return m[propId]?.frame ?? propId;
}

/** Selecting these moves the camera; toys and set dressing act in place. */
export function fliesOnSelect(entry: ManifestEntry | undefined): boolean {
  return !!entry && entry.kind !== "toy" && entry.kind !== "none";
}

/** Problems a type check cannot catch (project slugs resolve, links have targets). */
export function validateManifest(m: Manifest = manifest): string[] {
  const slugs = new Set(projects.map((p) => p.slug));
  const problems: string[] = [];
  for (const [id, e] of Object.entries(m)) {
    if (e.kind === "project" && (!e.projectSlug || !slugs.has(e.projectSlug))) {
      problems.push(`${id}: project slug "${e.projectSlug ?? ""}" not in lib/projects.ts`);
    }
    if (e.kind === "link" && !e.href) problems.push(`${id}: link without href`);
  }
  const covered = new Set(Object.values(m).map((e) => e.projectSlug));
  for (const p of projects) if (!covered.has(p.slug)) problems.push(`project "${p.slug}" has no object in the room`);
  return problems;
}
