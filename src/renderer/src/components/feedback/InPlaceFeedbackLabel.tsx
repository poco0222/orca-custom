import { Check } from 'lucide-react'
import { cn } from '@/lib/class-names'

const LAYER = 'col-start-1 row-start-1 inline-flex items-center justify-center gap-1.5'

/** A button label that swaps to a success state in place: both layers share one grid cell,
 *  so the button keeps the wider width and nothing beside it moves. */
export function InPlaceFeedbackLabel({
  done,
  doneLabel,
  children,
  muted = false
}: {
  done: boolean
  doneLabel: string
  children: React.ReactNode
  /** Ghost buttons tint the check; filled ones keep their foreground. */
  muted?: boolean
}): React.JSX.Element {
  return (
    <span className="inline-grid">
      <span className={cn(LAYER, done && 'invisible')}>{children}</span>
      <span className={cn(LAYER, !done && 'invisible')}>
        <Check className={cn('size-3.5', muted && 'text-status-success')} />
        {doneLabel}
      </span>
    </span>
  )
}
