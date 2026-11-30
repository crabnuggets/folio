/** Dot leaves: two monthly sheets held by one dot. Colours follow the theme through CSS tokens. */
export function Mark({ size = 32 }: { size?: number }) {
  return <svg className="mark" aria-hidden="true" width={size} height={size} viewBox="0 0 64 64">
    <rect width="64" height="64" rx="14.4" className="mark-tile" />
    <rect x="14" y="17" width="30" height="34" rx="6" className="mark-back" transform="rotate(12 37 44)" />
    <rect x="14" y="17" width="30" height="34" rx="6" className="mark-front" strokeWidth="2.4" />
    <circle cx="37" cy="44" r="6.2" className="mark-dot" strokeWidth="2.2" />
  </svg>;
}

export function Brand() {
  return <div className="brand"><Mark /><span className="brand-word">Folio</span></div>;
}
