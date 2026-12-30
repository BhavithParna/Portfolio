"use client";

import type { Scene } from "@/lib/builds/ascii";
import ScenePlayer from "./ScenePlayer";

/** Reduced motion: the scene's still, moved on a little by each press. */
export default function StillScene({ scene }: { scene: Scene }) {
  return <ScenePlayer scene={scene} className="bl-art" />;
}
