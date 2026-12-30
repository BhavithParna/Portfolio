import type { Metadata, Viewport } from "next";
import Channels from "@/components/index/TvPage";
import "./tv.css";

export const metadata: Metadata = {
  title: "Index",
  description: "The projects, and a few things besides.",
};

export const viewport: Viewport = { themeColor: "#0b1a2e" };

export default function IndexPage() {
  return (
    <main className="tv-page" data-dock-tone="dark">
      <Channels />
    </main>
  );
}
