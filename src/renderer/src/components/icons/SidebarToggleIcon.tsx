import type React from 'react'
import { PanelLeft, PanelRight } from 'lucide-react'

export function SidebarToggleIcon({
  side,
  size = 16,
  className
}: {
  side: 'left' | 'right'
  size?: number
  className?: string
}): React.JSX.Element {
  const Icon = side === 'left' ? PanelLeft : PanelRight
  return <Icon size={size} aria-hidden className={className} />
}
