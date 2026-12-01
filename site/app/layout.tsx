import type { Metadata, Viewport } from "next";
import "./globals.css";
import AnimatedBackground from "@/components/AnimatedBackground";
import DockNav from "@/components/DockNav";
import RoomMount from "@/components/room/RoomMount";

export const metadata: Metadata = {
  title: "Bhavith Parna — Biomedical Engineer",
  description: "Portfolio of Bhavith Parna — Biomedical Engineer, neurotech researcher, and hardware builder from Hyderabad.",
};

/* width/initial-scale come from Next's default viewport tag; zoom stays
   allowed. The theme colour tints a phone's browser bar to match the night
   nav (the Workshop's own layout swaps in its paper colour). */
export const viewport: Viewport = {
  themeColor: "#0b1a2c",
};

const FONTS =
  "https://fonts.googleapis.com/css2?family=Anton&family=EB+Garamond:ital,wght@0,400;0,500;1,400;1,500&family=Inter:wght@300;400;500;600;700;800;900&family=JetBrains+Mono:wght@400;500;700&family=Playfair+Display:ital,wght@0,600;0,700;0,900;1,500;1,600;1,700&family=Special+Elite&display=swap";

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-scroll-behavior: Next 16 only resets the CSS smooth scroll for route
    // changes when asked to, so a new page starts at the top instantly
    <html lang="en" className="h-full" data-scroll-behavior="smooth">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href={FONTS} />
      </head>
      {/* `relative` as a class, not an inline style: GSAP's ScrollTrigger pokes
          body.style while it registers (before hydration), which rewrote a
          server style attribute and tripped React's hydration warning. */}
      <body className="relative min-h-full flex flex-col antialiased">
        <AnimatedBackground />
        {/* the 3D room: created the first time the visitor is on "/", fixed behind the pages */}
        <RoomMount />
        <div style={{ position: "relative", zIndex: 1 }}>
          {children}
        </div>
        <DockNav />
      </body>
    </html>
  );
}
