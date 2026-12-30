import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Newsreader, Anton, Special_Elite, Playfair_Display, Martian_Mono } from "next/font/google";
import "./globals.css";
import "@/components/edition/edition.css";
import AnimatedBackground from "@/components/AnimatedBackground";
import Masthead from "@/components/edition/Masthead";
import RoomMount from "@/components/room/RoomMount";

export const metadata: Metadata = {
  title: "Bhavith Parna — Biomedical Engineer",
  description:
    "Portfolio of Bhavith Parna — Biomedical Engineer, neurotech researcher, and hardware builder from Hyderabad.",
};

/* width/initial-scale come from Next's default viewport tag; zoom stays
   allowed. The theme colour tints a phone's browser bar to match the night
   nav (the Workshop's own layout swaps in its paper colour). */
export const viewport: Viewport = {
  themeColor: "#0b1a2c",
};

const geist = Geist({ subsets: ["latin"], variable: "--font-geist-sans", display: "swap" });
const geistMono = Geist_Mono({ subsets: ["latin"], variable: "--font-geist-mono", display: "swap" });
// special-purpose faces kept for the horror gate and the typewriter letter
const anton = Anton({ subsets: ["latin"], weight: "400", variable: "--font-anton-face", display: "swap" });
const specialElite = Special_Elite({
  subsets: ["latin"],
  weight: "400",
  variable: "--font-typewriter",
  display: "swap",
});
// display face: headings, the name, the outlined numerals
const playfair = Playfair_Display({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "900"],
  style: ["normal", "italic"],
  variable: "--font-playfair",
  display: "swap",
});
// one variable family for reading and display; the optical-size axis lets the
// browser pick the right cut for each font-size (font-optical-sizing: auto)
const newsreader = Newsreader({
  subsets: ["latin"],
  variable: "--font-newsreader",
  display: "swap",
  style: ["normal", "italic"],
  axes: ["opsz"],
});

/* The edition's one mono, for the running header and other tiny type
   (--ed-mono). Martian Mono, because:
   - it is drawn like instrument lettering (wide, open, monoline), so it says
     "engineer" without saying "code editor" the way Geist/JetBrains do;
   - its plain monoline strokes sit against Playfair's hairline contrast
     instead of competing with it, like the sans folios in a serif magazine;
   - it is wide and generously spaced, so 10-11px stays legible over a photo;
   - its width axis lets the header use a slightly narrower cut (87.5) to fit
     five links on a phone. */
const martian = Martian_Mono({
  subsets: ["latin"],
  variable: "--font-martian",
  display: "swap",
  axes: ["wdth"],
});

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // data-scroll-behavior: Next 16 only resets the CSS smooth scroll for route
    // changes when asked to, so a new page starts at the top instantly
    <html
      lang="en"
      className={`h-full ${geist.variable} ${geistMono.variable} ${newsreader.variable} ${anton.variable} ${specialElite.variable} ${playfair.variable} ${martian.variable}`}
      data-scroll-behavior="smooth"
    >
      {/* `relative` as a class, not an inline style: GSAP's ScrollTrigger pokes
          body.style while it registers (before hydration), which rewrote a
          server style attribute and tripped React's hydration warning. */}
      <body className="relative min-h-full flex flex-col antialiased">
        <AnimatedBackground />
        {/* the 3D room: created the first time the visitor is on "/", fixed behind the pages */}
        <RoomMount />
        <div style={{ position: "relative", zIndex: 1 }}>{children}</div>
        <Masthead />
      </body>
    </html>
  );
}
