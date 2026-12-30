"use client";

import { builds } from "@/lib/builds/entries";
import ScenePlayer from "./ScenePlayer";
import StillScene from "./StillScene";

/*
  Everything that draws, behind one import(): the nine scenes, the player and
  the stage. Phones show no pictures and never fetch it (Timeline.tsx).
*/
export { builds };
export { startStage } from "./stage";

/** A project's picture in the flow: a tile at the end of the page, or the still beside an entry. */
export default function Picture({ slug, playing }: { slug: string; playing?: boolean }) {
  const { scene } = builds.find((b) => b.slug === slug)!;
  return playing === undefined ? (
    <StillScene scene={scene} />
  ) : (
    <ScenePlayer scene={scene} fps={15} playing={playing} />
  );
}
