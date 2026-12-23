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

/** One session's output speed; its tooltip says whether it is an average or an estimate. Its own component, so a new reading never redraws the row. */
export function SessionOutputRate({
  paneKey,
  inTree
}: {
  paneKey: string
  /** The glass tree's narrow column shows a shorter unit; its tooltip spells the unit out. */
  inTree: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const rate = useSessionOutputRate(paneKey)
  if (!rate) {
    return null
  }
  const live = rate.phase === 'live'
  const explanation = inTree
    ? live
      ? t('sidebar.outputRate.treeLiveHint', 'Output speed right now, in tokens/s')
      : t(
          'sidebar.outputRate.treeAverageHint',
          'Average output speed of the last turn in tokens/s, tool runs excluded'
        )
    : live
      ? t('sidebar.outputRate.liveHint', 'Output speed right now')
      : t(
          'sidebar.outputRate.averageHint',
          'Average output speed of the last turn, tool runs excluded'
        )
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          data-session-output-rate={rate.phase}
          className={cn(
            'shrink-0 text-3xs tabular-nums whitespace-nowrap',
            live ? 'text-foreground/80' : 'text-muted-foreground/85'
          )}
        >
          {rateText(rate.tokensPerSecond)}
          <span className="ml-0.5 hidden @[12rem]/agent-row:inline">
            {inTree ? t('sidebar.outputRate.treeUnit', '/s') : t('sidebar.outputRate.unit', 't/s')}
          </span>
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {explanation}
        {rate.approximate && (
          <div>
            {t(
              'sidebar.outputRate.estimateHint',
              'Estimated from streamed text; the provider may count differently'
            )}
          </div>
        )}
      </TooltipContent>
    </Tooltip>
  )
}
