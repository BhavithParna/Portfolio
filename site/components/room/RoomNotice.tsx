"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import "./room-notice.css";

/*
  What a phone visitor gets on "/" after tapping their way there (RoomMount decides). It lies over
  the room's still, which app/page.tsx has already painted, so it brings no picture of its own.
*/
export default function RoomNotice() {
  const heading = useRef<HTMLHeadingElement>(null);

  // focus, so that the heading is read out on arrival
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="room-notice">
      <div className="room-notice-text">
        <h1 ref={heading} tabIndex={-1}>
          Sorry, the room only works on a desktop.
        </h1>
        <p>Open this site on a computer to walk around it.</p>
        <Link href="/home">Back to the portfolio</Link>
      </div>
    </div>
  );
}
