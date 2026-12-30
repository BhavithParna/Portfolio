import Link from "next/link";
import { STILL_AVIF, STILL_JPG } from "@/lib/room/still";

/*
  "/" is the 3D room. The room itself is not part of this page: it lives in the root layout
  (components/room/RoomMount.tsx), so its Canvas survives navigation to the portfolio and back.
  This page only paints the room's still at once (hidden as soon as the room's own loader is up)
  and gives visitors without JavaScript a way in.
*/
export default function RoomPage() {
  return (
    <main className="room-splash">
      {/* the AVIF where it is supported (130 KB), else the JPEG (290 KB); same pair as the loader, so one fetch */}
      <picture>
        <source srcSet={STILL_AVIF} type="image/avif" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={STILL_JPG} alt="" fetchPriority="high" decoding="async" />
      </picture>
      <h1 className="sr-only">Bhavith Parna, the room</h1>
      <noscript>
        <p
          style={{
            position: "absolute",
            left: 28,
            bottom: 30,
            color: "#f4ecd8",
            fontFamily: "var(--font-mono, monospace)",
          }}
        >
          The room needs JavaScript. <Link href="/home">Read the portfolio</Link>
        </p>
      </noscript>
    </main>
  );
}
