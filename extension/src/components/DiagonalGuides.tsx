/**
 * MengTo `align-diagonal-guides` implementation:
 * Architectural vertical edge rails joined by mirrored SVG diagonal connectors
 * and centered 6px hollow endpoint squares. Hidden from assistive tech and pointer-transparent.
 */
export function DiagonalGuides() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 hidden overflow-hidden lg:block"
    >
      {/* Outer vertical rails aligned to 48px desktop edge margins */}
      <div className="kl-guide-rail left-12" />
      <div className="kl-guide-rail right-12" />

      {/* Inner vertical framing rails aligned to content grid */}
      <div className="kl-guide-rail left-[12%]" />
      <div className="kl-guide-rail right-[12%]" />

      {/* Mirrored top-left diagonal connector */}
      <svg
        className="absolute top-20 left-12 h-24 w-[calc(12%-48px)]"
        preserveAspectRatio="none"
      >
        <line
          x1="0%"
          y1="0%"
          x2="100%"
          y2="100%"
          stroke="rgba(245, 240, 230, 0.14)"
          strokeWidth="1"
          strokeDasharray="3 4"
        />
      </svg>

      {/* Mirrored top-right diagonal connector */}
      <svg
        className="absolute top-20 right-12 h-24 w-[calc(12%-48px)]"
        preserveAspectRatio="none"
      >
        <line
          x1="100%"
          y1="0%"
          x2="0%"
          y2="100%"
          stroke="rgba(245, 240, 230, 0.14)"
          strokeWidth="1"
          strokeDasharray="3 4"
        />
      </svg>

      {/* Centered 6px hollow endpoint registration squares */}
      <span className="kl-guide-node top-20 left-12" />
      <span className="kl-guide-node top-44 left-[12%]" />
      <span className="kl-guide-node top-20 right-12" />
      <span className="kl-guide-node top-44 right-[12%]" />
    </div>
  );
}
