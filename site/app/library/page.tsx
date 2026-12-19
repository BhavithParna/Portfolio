import type { Metadata, Viewport } from "next";
import LibraryApp from "@/components/library3d/LibraryApp";
import VoidApp from "@/components/library3d/VoidApp";
import TableApp from "@/components/library3d/table/TableApp";
import "./library.css";

export const metadata: Metadata = {
  title: "Library | Bhavith Parna",
  description: "The projects, and a few things besides, on one shelf.",
};

export const viewport: Viewport = { themeColor: "#05070b" };

/*
  Without ?v: the shelf in the dark (VoidApp). Earlier versions stay reachable:
  ?v=wall (the full wall), ?v=a (one lit shelf), ?v=b (the curated wall), ?v=c (the display table).
*/
export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ [key: string]: string | string[] | undefined }> }) {
  const v = (await searchParams).v;
  if (v === "c") return <TableApp />;
  if (v === "wall") return <LibraryApp key="wall" />;
  if (v === "a" || v === "b") return <LibraryApp key={v} variant={v} />;
  return <VoidApp />;
}
