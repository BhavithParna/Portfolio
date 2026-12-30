import Balatro from "@/components/Balatro";

/*
  /stare — "Something to Stare At": a full-screen swirl, hypnosis basically.
  Slow continuous rotation, no mouse interaction, fine grain (high pixelFilter
  + devicePixelRatio rendering). Navigation: the site's top bar stays over it,
  so there is always a way out by touch. Reduced motion gets a still frame.
*/

export const metadata = {
  title: "Something to Stare At — Bhavith Parna",
  description: "A cool animation to get lost in looking at.",
};

export default function StarePage() {
  return (
    <main style={{ position: "fixed", inset: 0 }}>
      <div style={{ position: "absolute", inset: 0 }}>
        <Balatro isRotate mouseInteraction={false} pixelFilter={2600} />
      </div>

      <div
        style={{
          position: "absolute",
          bottom: "calc(1.5rem + env(safe-area-inset-bottom, 0px))",
          left: 0,
          right: 0,
          zIndex: 2,
          padding: "0 1.25rem",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: "0.35rem",
          pointerEvents: "none",
          textAlign: "center",
        }}
      >
        <p className="t-label" style={{ color: "rgba(237,232,223,0.85)" }}>
          Beyond the Lab — Something to Stare At
        </p>
        <p
          style={{
            fontFamily: "var(--font-display)",
            fontWeight: 500,
            fontSize: "1.2rem",
            lineHeight: 1.3,
            color: "rgba(244,236,216,0.85)",
            textShadow: "0 1px 12px rgba(10,6,4,0.6)",
          }}
        >
          no goal here. stare a while, breathe.
        </p>
      </div>
    </main>
  );
}
