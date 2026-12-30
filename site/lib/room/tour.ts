/**
 * The guided tour (components/room/Tour.tsx): its stops, in the order of the top bar's places,
 * and the one sessionStorage flag that says the tour has already run in this tab. Free of three.js and
 * React, so the list can be checked against the manifest from node.
 */
import { manifest } from "./manifest";

type V3 = [number, number, number];

/**
 * How a stop's note and camera are set (engine/tour-note.ts). All optional: without them the note
 * goes where notes.ts finds room beside the anchor and the camera frames the whole prop.
 */
export interface TourHint {
  /** Meshes the camera must show whole (name prefixes, any prop); default the anchor's meshes. */
  aim?: string[];
  /**
   * The note's own spot, so it is the same every visit: on a wall or a window frame, its centre;
   * on the desk, where its foot stands (it leans back a little). `facing`: level, toward the reader.
   */
  note?: { at: V3; facing: V3; mount: "wall" | "desk" | "frame" };
  /** Card width in metres (a 13 cm card by default; bigger things get a bigger sheet). */
  size?: number;
  /** The direction the camera looks from (toward the camera); default the stop's own frame's. */
  from?: V3;
  /** The camera's field of view (default 36). Narrower stands further back: through the window, the sky photo then fills the glass. */
  fov?: number;
}

export interface TourStop {
  /** The camera frame to fly to (cameras.json: a prop id or a zone). */
  frame: string;
  /** The prop the caption is pinned beside (its on-screen box). */
  anchor: string;
  title: string;
  /** One sentence: what it is and what clicking it does. */
  text: string;
  hint?: TourHint;
}

export const TOUR: readonly TourStop[] = [
  {
    frame: "window",
    anchor: "window",
    title: "The window",
    text: "Click it to go out through the glass to the plain portfolio pages.",
    hint: {
      aim: ["window__glass"],
      size: 0.36,
      fov: 22,
      from: [0.52, 0, -0.85],
      note: { at: [1.92, 1.2, 0.024], facing: [0, 0, -1], mount: "frame" },
    },
  },
  {
    frame: "lamp",
    anchor: "lamp",
    title: "Desk lamp",
    text: "It lights the room; click it and the room goes to dusk.",
    hint: { aim: ["lamp"], size: 0.24, note: { at: [0.6, 0.75, -0.8], facing: [0.97, 0, 0.23], mount: "desk" } },
  },
  {
    frame: "workshop",
    anchor: "laptop",
    title: "The workbench",
    text: "Everything on this desk is something I built, and clicking one opens its project.",
    hint: { aim: ["laptop"], size: 0.3, note: { at: [0.004, 1.18, -1.42], facing: [1, 0, 0], mount: "wall" } },
  },
  {
    frame: "lego",
    anchor: "lego",
    title: "Lego kaiju",
    text: "A kaiju built from Lego bricks; click it to read about it.",
    hint: { aim: ["lego"], size: 0.2 },
  },
  {
    frame: "mug",
    anchor: "mug",
    title: "Coffee",
    text: "A mug of coffee; click it to read about it.",
    hint: { aim: ["mug"], size: 0.14, note: { at: [0.98, 0.75, -0.66], facing: [-0.2, 0, -0.98], mount: "desk" } },
  },
  {
    frame: "photo_frame",
    anchor: "photo_frame",
    title: "Framed photo",
    text: "A framed photo; click it to look at it.",
    hint: {
      aim: ["photo_frame"],
      size: 0.14,
      from: [0, 0.4, -1],
      note: { at: [0.72, 0.75, -0.3], facing: [0, 0, -1], mount: "desk" },
    },
  },
  {
    frame: "books",
    anchor: "books",
    title: "Bookshelf",
    text: "The project library: eleven projects, one book each, and you pull one out to read it.",
    hint: { aim: ["books_"], size: 0.28, note: { at: [0.004, 1.6, -0.64], facing: [1, 0, 0], mount: "wall" } },
  },
  {
    frame: "speaker",
    anchor: "speaker",
    title: "Speaker",
    text: "The room’s speaker; click it to read about the playlists.",
    hint: { aim: ["speaker"], size: 0.2 },
  },
  {
    frame: "tv",
    anchor: "tv",
    title: "Television",
    text: "An old television with a tape in it; click it twice to play the tape.",
    hint: { aim: ["tv_"], size: 0.3, note: { at: [2.72, 0.995, -0.004], facing: [0, 0, -1], mount: "wall" } },
  },
  {
    frame: "tape_deck",
    anchor: "tape_deck",
    title: "Cassette deck",
    text: "Each tape is a playlist; click a tape to play it, and click the deck for the next song.",
    hint: { aim: ["tape_deck"], size: 0.3, note: { at: [3.425, 0.98, -0.004], facing: [0, 0, -1], mount: "wall" } },
  },
  {
    frame: "luca_bed",
    anchor: "luca_bed",
    title: "Luca’s corner",
    text: "Luca is the dog; his bed or his pinboard opens a wall of photos of him.",
    hint: {
      aim: ["luca_bed_1", "luca_bed_5"],
      size: 0.3,
      from: [-0.9, 0.32, -0.25],
      note: { at: [3.896, 0.385, -0.86], facing: [-1, 0, 0], mount: "wall" },
    },
  },
  {
    frame: "basketball",
    anchor: "basketball",
    title: "Basketball",
    text: "A basketball on the floor; click it and it bounces.",
    hint: { aim: ["basketball"], size: 0.2 },
  },
  {
    frame: "cv_clipboard",
    anchor: "cv_clipboard",
    title: "Clipboard",
    text: "My CV lives on this clipboard.",
    hint: {
      aim: ["cv_clipboard"],
      size: 0.14,
      note: { at: [1.865, 0.75, -0.38], facing: [0.25, 0, -0.97], mount: "desk" },
    },
  },
  {
    frame: "envelope",
    anchor: "envelope",
    title: "Envelope",
    text: "Email, GitHub and LinkedIn are in here if you want to say hello.",
    hint: { aim: ["envelope"], size: 0.14, note: { at: [1.96, 0.75, -0.4], facing: [0.25, 0, -0.97], mount: "desk" } },
  },
];

/** The line the tour leaves behind when it hands the room back. */
export const TOUR_HANDOFF = "All yours. Drag to look, WASD to walk, click anything.";

/** sessionStorage key: set once the tour has been finished or skipped in this tab, so a reload or a return from /home does not run it again; a new tab or visit does. */
export const TOUR_KEY = "bp.tour";

/** True when this tab has not toured yet: no answer stored. Blocked storage counts as answered (no nagging). */
export function tourOffered(storage: Pick<Storage, "getItem"> | null): boolean {
  try {
    return !!storage && storage.getItem(TOUR_KEY) === null;
  } catch {
    return false;
  }
}

export function rememberTour(storage: Pick<Storage, "setItem"> | null, answer: "taken" | "declined"): void {
  try {
    storage?.setItem(TOUR_KEY, answer);
  } catch {
    /* blocked storage: the offer may come again, which is harmless */
  }
}

/** Stops whose frame or anchor is missing from the manifest (for a test; the tour skips them). */
export function tourProblems(): string[] {
  return TOUR.filter(
    (s) =>
      !manifest[s.anchor] || (!manifest[s.frame] && !["workshop", "library", "about", "contact"].includes(s.frame)),
  ).map((s) => `${s.frame}/${s.anchor}`);
}
