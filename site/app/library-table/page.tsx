import type { Metadata, Viewport } from "next";
import TableApp from "@/components/library3d/table/TableApp";

/* Temporary route for the display-table spike (version c of /library). */

export const metadata: Metadata = {
  title: "Library | Bhavith Parna",
  description: "The books on the table: the projects, and a few things besides.",
};

export const viewport: Viewport = { themeColor: "#0b1a2e" };

export default function LibraryTablePage() {
  return <TableApp />;
}
