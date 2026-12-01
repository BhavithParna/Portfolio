"use client";

/*
  The room's window hands the visitor to /home with a client-side navigation
  (components/room/RoomApp.tsx). Arriving that way, the hero must already be
  settled: no slide-in of the type, the overlay already on (the room brought
  it in during the camera move). This module carries that one fact across the
  route change. It imports nothing from three, so /home stays free of it.

  peek during render (stable across StrictMode double renders), clear in an
  effect after the page has mounted.
*/

let arriving = false;

export function markArrivalFromRoom(): void {
  arriving = true;
}

export function peekArrivalFromRoom(): boolean {
  return arriving;
}

export function clearArrivalFromRoom(): void {
  arriving = false;
}
