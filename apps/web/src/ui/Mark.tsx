/** The Balcon mark: an arch with a keyhole. Arch in the current colour, keyhole in brass. */
export function Mark({ size = 26, title }: { size?: number; title?: string }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} role={title ? "img" : "presentation"} aria-label={title} aria-hidden={title ? undefined : true}>
      <path d="M16 54V30a16 16 0 0 1 32 0v24" fill="none" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
      <path d="M10 54h44" stroke="currentColor" strokeWidth="3.5" strokeLinecap="round" />
      <g className="keyhole-glint" fill="var(--brass)">
        <circle cx="32" cy="33" r="4.5" />
        <path d="M29.6 35.5h4.8l1.6 9.5h-8z" />
      </g>
    </svg>
  );
}
