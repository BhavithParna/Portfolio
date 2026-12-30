"use client";

import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { probeCapability } from "@/lib/room/engine/capability";
import RoomNotice from "./RoomNotice";

/*
  Thin loader for the 3D room, mounted once in the root layout. The room (three.js, R3F, its CSS
  and its assets) is a separate chunk that is requested only the first time the visitor is on "/":
  a direct visit to /home downloads none of it. Once created, the Canvas stays mounted for the
  rest of the visit and is paused whenever the route is not "/".

  The capability gate (lib/room/engine/capability.ts, which imports nothing from three) runs
  first: a device that fails it is sent to /home, which replaces the old text "Pages" view.
  The exception is a phone that reached "/" from inside the site: it is told the room needs a
  desktop (RoomNotice). A phone that lands on "/" first still goes to /home, never to a notice.
  ?room=1 forces the room wherever WebGL2 exists; ?plain=1 goes to /home.
*/
const RoomApp = dynamic(() => import("./RoomApp"), { ssr: false, loading: () => null });

function gate(cameFromInside: boolean): "room" | "notice" | "home" {
  const params = new URLSearchParams(window.location.search);
  const flag = (n: string) => params.get(n) === "1" || params.get(n) === "true";
  if (flag("plain")) return "home";
  const cap = probeCapability();
  if (flag("room") ? cap.webgl2 : cap.ok) return "room";
  return cap.phone && cameFromInside && !flag("room") ? "notice" : "home";
}

export default function RoomMount() {
  const pathname = usePathname();
  const router = useRouter();
  const onRoot = pathname === "/";
  const [mounted, setMounted] = useState(false);
  const [notice, setNotice] = useState(false);
  // true once any other page has been on screen (this component lives as long as the visit)
  const beenElsewhere = useRef(false);

  useEffect(() => {
    if (!onRoot) {
      beenElsewhere.current = true;
      return;
    }
    if (mounted) return;
    const to = gate(beenElsewhere.current);
    if (to === "home") router.replace("/home");
    else if (to === "room") setMounted(true);
    else setNotice(true);
  }, [onRoot, mounted, router]);

  if (mounted) return <RoomApp active={onRoot} />;
  return onRoot && notice ? <RoomNotice /> : null;
}
