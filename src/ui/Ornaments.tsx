/** The four-point star the design scatters near its hero words. Decorative only. */
export function Sparkle({ size = 20, className = '' }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden className={className}>
      <path d="M12 0C12.6 7 17 11.4 24 12 17 12.6 12.6 17 12 24 11.4 17 7 12.6 0 12 7 11.4 11.4 7 12 0Z" fill="currentColor" />
    </svg>
  )
}

/** A line icon drawn from one path, normally one of ICON. Decorative: the button around it carries the words. */
export function Icon({ d, size = 20 }: { d: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  )
}

export const ICON = {
  edit: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  duplicate: 'M9 9h11v11H9zM15 9V4H4v11h5',
  reset: 'M4 5v5h5M4.6 10A8 8 0 1 1 4 13',
  delete: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
  close: 'M6 6l12 12M18 6 6 18',
  down: 'm6 9 6 6 6-6',
  plus: 'M12 4v16M4 12h16',
}

/**
 * A stat circle: a filled disc with a thin orange arc around it showing
 * `fraction` (0 to 1) clockwise from the top. Its children sit in the middle.
 *
 * Give it a pixel `size`, or leave that out and size it from `className`
 * (for example `size-[280px] tab:size-[420px]`) so it can change per breakpoint.
 * The ring is a size container, so children can scale with `cqi` units.
 */
export function Ring({ size, fraction, stroke = 2.5, gap = '4.5%', children, className = '' }: {
  size?: number
  fraction: number
  stroke?: number
  /** Space between the arc and the disc, in px or as a share of the width. */
  gap?: number | string
  children?: React.ReactNode
  className?: string
}) {
  const deg = Math.max(0, Math.min(1, fraction)) * 360
  const mask = `radial-gradient(closest-side, transparent calc(100% - ${stroke + 0.5}px), #000 calc(100% - ${stroke}px))`
  return (
    <div className={`@container relative shrink-0 ${className}`} style={size ? { width: size, height: size } : undefined}>
      <div
        aria-hidden
        className="absolute inset-0 rounded-full"
        style={{
          background: `conic-gradient(var(--accent) 0deg ${deg}deg, transparent ${deg}deg 360deg)`,
          WebkitMask: mask,
          mask,
        }}
      />
      <div className="absolute flex flex-col items-center justify-center rounded-full bg-surface text-center" style={{ inset: gap }}>
        {children}
      </div>
    </div>
  )
}

/** The divider in "Dose | 20 g": a short orange rule between a label and its figure. */
export function Rule({ className = 'h-7' }: { className?: string }) {
  return <span aria-hidden className={`w-px shrink-0 bg-accent ${className}`} />
}
