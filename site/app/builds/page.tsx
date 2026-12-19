import type { Metadata, Viewport } from "next";
// Shell owns the edition primitives and the masthead (components/edition). The masthead
// is drawn by the root layout's nav until the Shell agent swaps it; nothing to import here.
import { Echo } from "@/components/edition/Echo";
import "./builds.css";

export const metadata: Metadata = {
  title: "Builds | Bhavith Parna",
  description: "A log of what I have built: devices, software and research, newest first.",
};

export const viewport: Viewport = { themeColor: "#0b1a2e" };

export default function BuildsPage() {
  return (
    <main className="bl-page" data-dock-tone="dark">
      <header className="bl-head">
        <Echo as="h1" layers={3} className="bl-title">Builds</Echo>
      </header>

      <p className="bl-soon">Coming soon.</p>
    </main>
  );
}
