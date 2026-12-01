import Link from "next/link";
import { projects, shelveProjects } from "@/lib/projects";
import { notFound } from "next/navigation";
import BackLink from "@/components/BackLink";

export function generateStaticParams() {
  return projects.map(p => ({ slug: p.slug }));
}

const excuses = [
  "Looks like I got lazy again — come back after a while.",
  "The write-up is still in the darkroom. Come back once it develops.",
  "I was going to document this. Then I made coffee instead. Check back soon.",
  "Under construction — the intern (me) is on an indefinite break.",
  "The ink hasn't dried on this one yet. Swing by later.",
];

export default async function ProjectPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const shelved = shelveProjects();
  const index = shelved.findIndex(s => s.project.slug === slug);
  if (index === -1) notFound();
  const { project, number, volume, companion } = shelved[index];

  return (
    <main>
      <section className="sb-page pj-page" data-dock-tone="light">
        <span className="sb-deckle sb-deckle-bottom" />
        <div className="sb-wrap pj-enter" style={{ width: "100%", textAlign: "center" }}>
          <div style={{ marginBottom: "2rem" }}>
            <BackLink href="/projects" label="All Projects" />
          </div>

          <h1 className="wk-h pj-h">
            <span className="wk-h-echo" aria-hidden="true">{project.title}</span>
            <span className="wk-h-main">{project.title}</span>
          </h1>
          <p className="pj-meta">
            <span>No. {number}{volume && ` · Vol. ${volume}`}</span>
            <span className="pj-sep" aria-hidden="true"> · </span>
            <span>{project.context}</span>
            <span className="pj-sep" aria-hidden="true"> · </span>
            <span>{project.dates}</span>
          </p>

          {project.classified ? (
            <>
              <span
                className="sb-stamp"
                style={{ display: "inline-block", fontSize: "1.4rem", padding: "0.6rem 1.6rem", transform: "rotate(-4deg)", marginBottom: "2rem" }}
              >
                CLASSIFIED
              </span>
              <p style={{ fontFamily: "'EB Garamond', serif", fontStyle: "italic", fontSize: "1.4rem", color: "var(--sb-ink-soft)", maxWidth: 520, margin: "0 auto" }}>
                This one stays in the sealed envelope for now. If I told you, I&apos;d have to redact you.
              </p>
            </>
          ) : (
            <p style={{ fontFamily: "'EB Garamond', serif", fontStyle: "italic", fontSize: "1.5rem", color: "var(--sb-ink-soft)", maxWidth: 520, margin: "0 auto" }}>
              {excuses[index % excuses.length]}
            </p>
          )}

          {companion && (
            <p style={{ marginTop: "3rem", fontFamily: "'Inter', sans-serif", fontSize: "0.62rem", fontWeight: 600, letterSpacing: "0.16em", textTransform: "uppercase", color: "var(--sb-ink-soft)" }}>
              Bound with{" "}
              <Link href={`/projects/${companion.slug}`} style={{ color: "var(--sb-terra)", textDecoration: "none", borderBottom: "1px solid currentColor" }}>
                {companion.title}
              </Link>
            </p>
          )}
        </div>
      </section>
    </main>
  );
}
