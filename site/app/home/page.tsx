"use client";

import { AnimatePresence, motion } from "framer-motion";
import Hero from "@/components/sections/Hero";
import About from "@/components/sections/About";
import Library from "@/components/sections/Library";
import Contact from "@/components/sections/Contact";
import { useEffect, useState } from "react";
import { useScene } from "@/lib/sceneStore";
import { clearArrivalFromRoom, peekArrivalFromRoom } from "@/lib/roomHandoff";

const sceneFade = {
  initial: { opacity: 0, scale: 0.985 },
  animate: { opacity: 1, scale: 1 },
  exit: { opacity: 0, scale: 1.015 },
  transition: { duration: 0.45, ease: "easeInOut" as const },
};

export default function Home() {
  // Scene lives in a global store — the dock (root layout) drives it.
  const scene = useScene();
  // Arrived through the room's window (a client-side navigation): the camera has just flown into
  // this same sky, so the page fades in over it with the hero already settled (globals.css).
  const [fromRoom] = useState(peekArrivalFromRoom);
  useEffect(() => clearArrivalFromRoom(), []);

  return (
    <main className="stage" data-from-room={fromRoom ? "" : undefined}>
      {/* The room (/) hands off to this page mid-sky: initial={false} paints
          the first scene at full opacity instead of fading it in. Later scene
          changes still fade. */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={scene} className="scene" {...sceneFade}>
          {scene === "home" && <Hero />}
          {scene === "about" && <About />}
          {scene === "library" && <Library />}
          {scene === "contact" && <Contact />}
        </motion.div>
      </AnimatePresence>
    </main>
  );
}
