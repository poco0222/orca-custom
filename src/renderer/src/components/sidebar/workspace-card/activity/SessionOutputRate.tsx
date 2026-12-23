import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useSessionOutputRate } from '@/runtime/native-chat/status/session-output-rate'
import './session-output-rate.css'

function rateText(tokensPerSecond: number): string {
  return String(
    tokensPerSecond < 9.95 ? Math.round(tokensPerSecond * 10) / 10 : Math.round(tokensPerSecond)
  )
}

/** One session's output speed; ≈ marks an estimate, and its tooltip says what was measured. Its own component, so a new reading never redraws the row. */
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
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-session-output-rate={rate.phase}
          data-rate-long={reading.length > 3 ? '' : undefined}
          className={cn(
            'shrink-0 text-3xs tabular-nums whitespace-nowrap',
            live ? 'text-foreground/80' : 'text-muted-foreground/85'
          )}
        >
          {rate.approximate && <span data-rate-approximate="">≈</span>}
          {reading}
          <span data-rate-unit="" className="ml-0.5 hidden @[12rem]/agent-row:inline">
            {inTree ? t('sidebar.outputRate.treeUnit', '/s') : t('sidebar.outputRate.unit', 't/s')}
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        <div>
          {live
            ? t(
                'sidebar.outputRate.liveHint',
                'Estimated output speed over the last 3 seconds, in tokens/s'
              )
            : t('sidebar.outputRate.averageHint', 'Average output speed of this turn, in tokens/s')}
        </div>
        {!live && (
          <div>
            {t(
              'sidebar.outputRate.averageScopeHint',
              'Includes the wait for the first token; known tool and approval time is excluded'
            )}
          </div>
        )}
        <div>
          {live
            ? t(
                'sidebar.outputRate.liveEstimateHint',
                'Estimated from streamed text, not model-reported usage'
              )
            : rate.approximate
              ? t(
                  'sidebar.outputRate.estimateHint',
                  'Estimated: token count or timing may be inexact'
                )
              : t('sidebar.outputRate.usageHint', 'Token count from model-reported usage')}
        </div>
      </TooltipContent>
    </Tooltip>
  )
}
