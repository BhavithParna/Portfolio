import type { Metadata, Viewport } from "next";
import Timeline from "@/components/builds/Timeline";
import { SmoothScroll } from "@/components/edition/SmoothScroll";
import { builds } from "@/lib/builds/entries";
import "./builds.css";

export const metadata: Metadata = {
  title: "Builds | Bhavith Parna",
  description: "A log of what I have built: devices, software and research, newest first.",
};

export const viewport: Viewport = { themeColor: "#0b1a2e" };

/** The words only: the browser fetches the pictures separately, and a phone not at all. */
const entries = builds.map(({ slug, title, dates, context, points }) => ({ slug, title, dates, context, points }));

export default function BuildsPage() {
  return (
    <SmoothScroll>
      <main className="bl-page" data-dock-tone="dark">
        <Timeline entries={entries} />
      </main>
    </SmoothScroll>
  );
}
