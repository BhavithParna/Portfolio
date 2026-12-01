"use client";

import { useFrame, useThree } from "@react-three/fiber";
import { useEffect, useRef, type RefObject } from "react";
import type { PerspectiveCamera } from "three";
import { createRoomCore, type RoomCore } from "@/lib/room/engine/core";

/*
  The room inside the R3F Canvas. It creates the engine (lib/room/engine/core.ts) on R3F's
  renderer, scene and camera, and drives it from ONE useFrame with a render priority (so R3F's
  own render is off and the post chain draws the frame).

  Frame scheduling (the Canvas runs frameloop="demand"): while anything moves, every frame asks
  for the next; when the room is still, the next frame is asked for at the grain cadence
  (core.idleFps: 14 per second, or the lattice's own cadence while it drifts on screen at the
  landing view, engine/lattice.ts) instead of 60. Nothing here touches React state per frame.
*/
export default function RoomScene({
  onCore,
  live,
  hostRef,
}: {
  onCore: (core: RoomCore | null) => void;
  /** The room is on screen (or handing over to /home): frames may be drawn. */
  live: boolean;
  hostRef: RefObject<HTMLDivElement | null>;
}) {
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const setDpr = useThree((s) => s.setDpr);
  const invalidate = useThree((s) => s.invalidate);
  const width = useThree((s) => s.size.width);
  const height = useThree((s) => s.size.height);
  const coreRef = useRef<RoomCore | null>(null);
  const timer = useRef(0);
  const liveRef = useRef(live);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const core = createRoomCore({
      gl,
      scene,
      camera,
      host,
      setPixelRatio: (pr) => setDpr(pr),
      invalidate: () => {
        if (liveRef.current) invalidate();
      },
    });
    coreRef.current = core;
    core.setViewport(gl.domElement.clientWidth || window.innerWidth, gl.domElement.clientHeight || window.innerHeight);
    onCore(core);
    return () => {
      window.clearTimeout(timer.current);
      coreRef.current = null;
      onCore(null);
      core.dispose();
    };
  }, [gl, scene, camera, setDpr, invalidate, onCore, hostRef]);

  useEffect(() => {
    coreRef.current?.setViewport(width, height);
  }, [width, height]);

  useEffect(() => {
    liveRef.current = live;
    if (live) invalidate();
    else window.clearTimeout(timer.current);
  }, [live, invalidate]);

  useFrame((_, delta) => {
    const core = coreRef.current;
    if (!core) return;
    const busy = core.tick(delta);
    window.clearTimeout(timer.current);
    if (!liveRef.current) return;
    if (busy) invalidate();
    else timer.current = window.setTimeout(() => invalidate(), 1000 / core.idleFps);
  }, 1);

  return null;
}
