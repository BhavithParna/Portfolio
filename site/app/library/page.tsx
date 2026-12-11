import type { Metadata, Viewport } from "next";
import LibraryApp from "@/components/library3d/LibraryApp";
import TableApp from "@/components/library3d/table/TableApp";
import "./library.css";

export const metadata: Metadata = {
  title: "Library | Bhavith Parna",
  description: "A wall of books: the projects, and a few things besides.",
};

export const viewport: Viewport = { themeColor: "#0b1a2e" };

/* ?v=a (one lit shelf), ?v=b (the curated wall) and ?v=c (the display table) are trial versions; without it, the full wall. */
export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const v = (await searchParams).v;
  if (v === "c") return <TableApp />;
  const variant = v === "a" || v === "b" ? v : undefined;
  return <LibraryApp key={variant ?? "wall"} variant={variant} />;
}
