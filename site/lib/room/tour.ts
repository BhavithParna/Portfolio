/**
 * The guided tour (components/room/Tour.tsx): its stops, in the order of the top bar's places,
 * and the one localStorage flag that says the visitor has been offered it. Free of three.js and
 * React, so the list can be checked against the manifest from node.
 */
import { manifest } from './manifest';

export interface TourStop {
  /** The camera frame to fly to (cameras.json: a prop id or a zone). */
  frame: string;
  /** The prop the caption is pinned beside (its on-screen box). */
  anchor: string;
  title: string;
  /** One sentence: what it is and what clicking it does. */
  text: string;
}

export const TOUR: readonly TourStop[] = [
  {
    frame: 'window',
    anchor: 'window',
    title: 'The window',
    text: 'Click it to go out through the glass to the plain portfolio pages.',
  },
  {
    frame: 'lamp',
    anchor: 'lamp',
    title: 'Desk lamp',
    text: 'It lights the room; click it and the room goes to dusk.',
  },
  {
    frame: 'workshop',
    anchor: 'laptop',
    title: 'The workbench',
    text: 'Everything on this desk is something I built, and clicking one opens its project.',
  },
  {
    frame: 'books',
    anchor: 'books',
    title: 'Bookshelf',
    text: 'The project library: eleven projects, one book each, and you pull one out to read it.',
  },
  {
    frame: 'tv',
    anchor: 'tv',
    title: 'Television',
    text: 'Horror films at 2am, and yes, you can click it, but I wouldn’t.',
  },
  {
    frame: 'luca_bed',
    anchor: 'luca_bed',
    title: 'Luca’s corner',
    text: 'Luca is the dog; his bed or his pinboard opens a wall of photos of him.',
  },
  {
    frame: 'photo_frame',
    anchor: 'photo_frame',
    title: 'Framed photo',
    text: 'Me, roughly: click it for the short version of who I am.',
  },
  {
    frame: 'cv_clipboard',
    anchor: 'cv_clipboard',
    title: 'Clipboard',
    text: 'My CV lives on this clipboard.',
  },
  {
    frame: 'envelope',
    anchor: 'envelope',
    title: 'Envelope',
    text: 'Email, GitHub and LinkedIn are in here if you want to say hello.',
  },
];

/** The line the tour leaves behind when it hands the room back. */
export const TOUR_HANDOFF = 'All yours. Drag to look, WASD to walk, click anything.';

/** localStorage key: set once the visitor has answered the offer (took the tour or not). */
export const TOUR_KEY = 'bp.tour';

/** True on a first visit: no answer stored. Blocked storage counts as answered (no nagging). */
export function tourOffered(storage: Pick<Storage, 'getItem'> | null): boolean {
  try {
    return !!storage && storage.getItem(TOUR_KEY) === null;
  } catch {
    return false;
  }
}

export function rememberTour(storage: Pick<Storage, 'setItem'> | null, answer: 'taken' | 'declined'): void {
  try {
    storage?.setItem(TOUR_KEY, answer);
  } catch {
    /* private mode: the offer may come again, which is harmless */
  }
}

/** Stops whose frame or anchor is missing from the manifest (for a test; the tour skips them). */
export function tourProblems(): string[] {
  return TOUR.filter((s) => !manifest[s.anchor] || (!manifest[s.frame] && !['workshop', 'library', 'about', 'contact'].includes(s.frame))).map(
    (s) => `${s.frame}/${s.anchor}`,
  );
}
