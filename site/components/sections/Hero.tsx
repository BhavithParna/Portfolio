/*
  The landing scene of /home. The 3D room at "/" flies through its window
  into this same sky and then navigates here, so the photo must be on screen
  from the first paint: no intro overlay, and nothing that hides .hs-bg. Only
  the type (name, role, credit) staggers in over the sky.

  The photo is an <img> in the server HTML (not a CSS background), so the
  browser starts fetching it while it is still parsing the document.
*/
export default function Hero() {
  return (
    <section className="hs-hero" id="hero">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="hs-bg" src="/images/hero-night.jpg" alt="" aria-hidden="true" fetchPriority="high" decoding="sync" draggable={false} />
      <div className="hs-overlay" />

      <div className="hs-content">
        <div className="hs-name">
          <div className="hs-name-row hero-item" style={{ animationDelay: "0.25s" }}>
            <span className="hs-name-echo" style={{ fontWeight: 700, WebkitTextStroke: "1.5px #c1502e" }}>
              BHAVITH
            </span>
            <span className="hs-name-main" style={{ fontWeight: 700, color: "#f4ecd8" }}>BHAVITH</span>
          </div>
          <div className="hs-name-row hero-item" style={{ animationDelay: "0.35s" }}>
            <span className="hs-name-echo" style={{ fontStyle: "italic", fontWeight: 600, WebkitTextStroke: "1.5px #3c7268" }}>Parna</span>
            <span className="hs-name-main" style={{ fontStyle: "italic", fontWeight: 600, color: "#e8763f" }}>Parna</span>
          </div>
        </div>

        <p className="hs-role hero-item" style={{ animationDelay: "0.4s" }}>
          Biomedical Engineer
        </p>
      </div>

      <p className="hs-credit hero-item" style={{ animationDelay: "0.6s" }}>
        Sky &mdash; <a href="https://polyhaven.com/a/kloppenheim_07_puresky" target="_blank" rel="noopener noreferrer">Greg Zaal</a> / Poly Haven
      </p>
    </section>
  );
}
