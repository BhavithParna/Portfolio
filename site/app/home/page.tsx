"use client";

import Hero from "@/components/sections/Hero";
import About from "@/components/sections/About";
import Contact from "@/components/sections/Contact";
import { SmoothScroll } from "@/components/edition/SmoothScroll";
import Grain from "@/components/edition/Grain";
import { useEffect, useState } from "react";
import { clearArrivalFromRoom, peekArrivalFromRoom } from "@/lib/roomHandoff";

/*
  /home: the Night Edition. One continuous page on the window scroller
  (Lenis + ScrollTrigger, no nested scroll containers):
  the cover (Hero) sinks through the clouds into About, then Contact.
  The running header is the root layout's masthead; the grain belongs to
  this page. The Library has its own page (/library).
*/
export default function Home() {
  // Arrived through the room's window (a client-side navigation): the camera has just flown into
  // this same sky, so the page fades in over it with the hero already settled (globals.css).
  const [fromRoom] = useState(peekArrivalFromRoom);
  useEffect(() => clearArrivalFromRoom(), []);

  return (
    <SmoothScroll>
      <main className="ed-home" data-from-room={fromRoom ? "" : undefined}>
        <Hero />
        <About />
        <Contact />
      </main>
      <Grain />
    </SmoothScroll>
  );
}
