import { notFound } from "next/navigation";
import Lab from "./Lab";

/** Dev only: every scene large. ?scene=<slug> shows one, ?t=<seconds> freezes it there. */
export default async function LabPage({
  searchParams,
}: {
  searchParams: Promise<{ scene?: string | string[]; t?: string | string[] }>;
}) {
  if (process.env.NODE_ENV === "production") notFound();
  const { scene, t } = await searchParams;
  const at = typeof t === "string" && t !== "" ? Number(t) : NaN;
  return (
    <Lab
      slug={typeof scene === "string" ? scene : undefined}
      at={Number.isFinite(at) ? Math.min(600, Math.max(0, at)) : undefined}
    />
  );
}
