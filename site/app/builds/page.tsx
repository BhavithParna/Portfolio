import type { Metadata, Viewport } from "next";
import Timeline from "@/components/builds/Timeline";
import { SmoothScroll } from "@/components/edition/SmoothScroll";
import "./builds.css";

export const metadata: Metadata = {
  title: "Builds | Bhavith Parna",
  description: "A log of what I have built: devices, software and research, newest first.",
};

export const viewport: Viewport = { themeColor: "#0b1a2e" };

export default function BuildsPage() {
  return (
    <SmoothScroll>
      <main className="bl-page" data-dock-tone="dark">
        <Timeline />
      </main>
    </SmoothScroll>
  );
}
