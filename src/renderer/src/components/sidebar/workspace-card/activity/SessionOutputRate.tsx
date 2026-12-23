import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useSessionOutputRate } from '@/runtime/native-chat/status/session-output-rate'
import './session-output-rate.css'

function rateText(tokensPerSecond: number): string {
  return String(
    tokensPerSecond < 9.95 ? Math.round(tokensPerSecond * 10) / 10 : Math.round(tokensPerSecond)
  )
}

/** One session's output speed. Its own component, so a new reading never redraws the row. */
export function SessionOutputRate({
  paneKey,
  inTree
}: {
  paneKey: string
  /** The glass tree's narrow column shows a shorter unit. */
  inTree: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const rate = useSessionOutputRate(paneKey)
  if (!rate) {
    return null
  }
  const live = rate.phase === 'live'
  const reading = rateText(rate.tokensPerSecond)
  return (
    <span
      data-session-output-rate={rate.phase}
      data-rate-long={reading.length > 3 ? '' : undefined}
      className={cn(
        'shrink-0 text-3xs tabular-nums whitespace-nowrap',
        live ? 'text-foreground/80' : 'text-muted-foreground/85'
      )}
    >
      {reading}
      <span data-rate-unit="" className="ml-0.5 hidden @[12rem]/agent-row:inline">
        {inTree ? t('sidebar.outputRate.treeUnit', '/s') : t('sidebar.outputRate.unit', 't/s')}
      </span>
    </span>
  )
}
