"use client";

import dynamic from "next/dynamic";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { probeCapability } from "@/lib/room/engine/capability";

/*
  Thin loader for the 3D room, mounted once in the root layout. The room (three.js, R3F, its CSS
  and its assets) is a separate chunk that is requested only the first time the visitor is on "/":
  a direct visit to /home downloads none of it. Once created, the Canvas stays mounted for the
  rest of the visit and is paused whenever the route is not "/".

  The capability gate (lib/room/engine/capability.ts, which imports nothing from three) runs
  first: a device that fails it is sent to /home, which replaces the old text "Pages" view.
  ?room=1 forces the room wherever WebGL2 exists; ?plain=1 goes to /home.
*/
const RoomApp = dynamic(() => import("./RoomApp"), { ssr: false, loading: () => null });

function roomAllowed(): boolean {
  const params = new URLSearchParams(window.location.search);
  const flag = (n: string) => params.get(n) === "1" || params.get(n) === "true";
  if (flag("plain")) return false;
  const cap = probeCapability();
  if (flag("room")) return cap.webgl2;
  return cap.ok;
}

export default function RoomMount() {
  const pathname = usePathname();
  const router = useRouter();
  const onRoot = pathname === "/";
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (!onRoot || mounted) return;
    if (roomAllowed()) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- the gate needs the browser (WebGL probe)
      setMounted(true);
    } else router.replace("/home");
  }, [onRoot, mounted, router]);

  return mounted ? <RoomApp active={onRoot} /> : null;
}
