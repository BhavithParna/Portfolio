import type { Viewport } from "next";

/* The Workshop pages are cream paper: tint a phone's browser bar to match. */
export const viewport: Viewport = {
  themeColor: "#efe6d2",
};

export default function ProjectsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
