import type { Metadata, Viewport } from "next";
import LibraryApp from "@/components/library3d/LibraryApp";
import "./library.css";

export const metadata: Metadata = {
  title: "Library | Bhavith Parna",
  description: "A wall of books: the projects, and a few things besides.",
};

export const viewport: Viewport = { themeColor: "#0b1a2e" };

export default function LibraryPage() {
  return <LibraryApp />;
}
