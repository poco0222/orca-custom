// The pill at the bottom of the window that stands in for a minimized connector setup until Expand or ✕.
import React, { useId } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NoticeCloseButton } from '@/components/ui/notice-close-button'
import { cn } from '@/lib/class-names'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { BotAppBrandLogo } from './apps/BotAppBrandLogo'
import { BotAppLogoBadge } from './apps/BotAppStepParts'

export function ConnectorSetupPill({
  connector,
  text,
  badge,
  resumeLabel,
  stopLabel,
  onExpand,
  onStop,
  aboveWorkspace = false
}: {
  connector: React.ComponentProps<typeof BotAppBrandLogo>['app']
  text: React.ReactNode
  badge: 'done' | 'waiting' | null
  resumeLabel?: string
  /** Names the setup ✕ ends, e.g. "Stop adding Scout to Linear". */
  stopLabel: string
  onExpand: () => void
  onStop: () => void
  aboveWorkspace?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const textId = useId()
  const highlightResume = resumeLabel !== undefined
  return createPortal(
    <div
      role="status"
      aria-labelledby={textId}
      data-connector-setup-surface=""
      className={cn(
        'fixed bottom-9 left-1/2 flex -translate-x-1/2 items-center rounded-xl border text-[13px] text-popover-foreground',
        highlightResume
          ? 'min-h-[44px] w-max max-w-[calc(100vw-32px)] gap-2.5 border-(--notice-border) bg-(--notice-surface) py-2 pr-4 pl-2.5 shadow-notice'
          : 'h-9 w-[min(372px,calc(100vw-24px))] gap-1.5 border-floating-border bg-popover pr-1 pl-0.5 shadow-floating',
        aboveWorkspace ? 'z-[47]' : 'z-40'
      )}
    >
      <span aria-hidden className="relative shrink-0">
        <BotAppBrandLogo app={connector} />
        {badge ? <BotAppLogoBadge kind={badge} size="sm" /> : null}
      </span>
      <div
        className={
          highlightResume
            ? 'flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-2'
            : 'contents'
        }
      >
        <p
          id={textId}
          className={cn(
            'min-w-0 font-medium',
            highlightResume
              ? 'line-clamp-3 max-w-full flex-auto leading-snug wrap-anywhere'
              : cn('ml-0.5 flex-1', aboveWorkspace ? 'truncate' : 'flex whitespace-pre')
          )}
          title={(aboveWorkspace || highlightResume) && typeof text === 'string' ? text : undefined}
        >
          {text}
        </p>
        <Button size="sm" variant={highlightResume ? 'notice-primary' : 'ghost'} onClick={onExpand}>
          {resumeLabel ?? t('bots.github.pill.expand', 'Expand')}
        </Button>
      </div>
      {highlightResume ? (
        <NoticeCloseButton label={stopLabel} onClick={onStop} />
      ) : (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="ghost" aria-label={stopLabel} onClick={onStop}>
              <X />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">{t('bots.github.pill.stopTip', 'Stop')}</TooltipContent>
        </Tooltip>
      )}
    </div>,
    document.body
  )
}
