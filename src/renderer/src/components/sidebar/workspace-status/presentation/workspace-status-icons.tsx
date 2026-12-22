import React from 'react'

// Hugeicons "checkmark-circle-02" and "clock-01" outlines; the ring is opaque so rows never show through.
function StatusRing({
  className,
  filled = false,
  children
}: {
  className?: string
  filled?: boolean
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <svg
      className={className}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="12" cy="12" r="10" fill={filled ? 'currentColor' : 'var(--background)'} />
      {children}
    </svg>
  )
}

export function ConductorDoneIcon({ className }: { className?: string }): React.JSX.Element {
  return (
    <StatusRing className={className} filled>
      <path d="m8 12.5 2.5 2.5L16 9" stroke="currentColor" className="text-white" />
    </StatusRing>
  )
}

export function ConductorReviewIcon({ className }: { className?: string }): React.JSX.Element {
  return (
    <StatusRing className={className}>
      <path d="m8 12.5 2.5 2.5L16 9" />
    </StatusRing>
  )
}

export function ConductorProgressIcon({ className }: { className?: string }): React.JSX.Element {
  return (
    <StatusRing className={className}>
      <path d="M12 8v4l2 2" />
    </StatusRing>
  )
}
