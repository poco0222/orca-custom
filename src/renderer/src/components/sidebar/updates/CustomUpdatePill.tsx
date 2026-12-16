import { useState } from 'react'
import { CircleAlert, CircleCheck, Clock3, Download, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import {
  cancelCustomUpdate,
  checkCustomUpdate,
  customStageStep,
  customUpdateKey,
  customUpdateTarget,
  customUpdateText,
  dismissCustomUpdate,
  prepareCustomUpdate,
  readCustomUpdate,
  restartToCustomUpdate,
  useCustomUpdateUi
} from '../../maintenance/custom-update/custom-update-model'
import {
  SIDEBAR_UPDATE_PILL_CLASS,
  SIDEBAR_UPDATE_PILL_TRIGGER_CLASS
} from './sidebar-update-pill-classes'

/** Orca Custom's sidebar pill: same surface as the stock pill, local build phases only. */
export function CustomUpdatePill(): React.JSX.Element | null {
  const t = useTranslate()
  const custom = useAppStoreKey('updateStatus', readCustomUpdate)
  const ui = useCustomUpdateUi()
  const [open, setOpen] = useState(false)
  if (!custom) {
    return null
  }
  const { phase } = custom
  const version = custom.version ?? ''
  const target = customUpdateTarget(custom)
  const refusal = ui.refusal?.key === customUpdateKey(custom) ? ui.refusal.text : null
  const working = phase === 'checking' || phase === 'building' || phase === 'installing'
  const failed = phase === 'error' && !target
  const step = phase === 'building' ? customStageStep(custom.stage) : ''

  const label =
    phase === 'checking'
      ? t('settings.customUpdate.checking', 'Checking for updates…')
      : phase === 'building'
        ? t('sidebarPill.customPreparing', 'Preparing {{version}}', { version })
        : phase === 'installing'
          ? t('settings.customUpdate.installing', 'Restarting to update…')
          : phase === 'available'
            ? t('sidebarPill.customAvailable', 'Orca {{version}} available', { version })
            : phase === 'ready' || target
              ? t('sidebarPill.customReady', 'Orca {{version}} ready', { version })
              : t('settings.customUpdate.failedTitle', "Update didn't finish")
  const [Icon, iconClass] = working
    ? [Loader2, 'animate-spin text-muted-foreground motion-reduce:animate-none']
    : failed
      ? [CircleAlert, '']
      : refusal
        ? [Clock3, 'text-status-warning-text']
        : target
          ? [CircleCheck, 'text-status-success']
          : [Download, 'text-muted-foreground']
  const action =
    phase === 'building'
      ? { label: t('settings.customUpdate.cancel', 'Cancel'), run: cancelCustomUpdate }
      : phase === 'available'
        ? { label: t('settings.customUpdate.prepare', 'Prepare'), run: prepareCustomUpdate }
        : target
          ? {
              label: t('settings.customUpdate.restart', 'Restart and update'),
              run: () => restartToCustomUpdate(custom, t),
              disabled: ui.restarting
            }
          : failed
            ? { label: t('settings.customUpdate.retry', 'Try again'), run: checkCustomUpdate }
            : null
  const detail = [customUpdateText(custom, t), step].filter(Boolean).join(' ')
  const canDismiss = phase === 'available' || phase === 'ready' || phase === 'error'

  return (
    <div>
      <span role="status" className="sr-only">
        {working ? label : ''}
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <div
          data-sidebar-update-pill=""
          data-phase={phase}
          className={cn(
            SIDEBAR_UPDATE_PILL_CLASS,
            failed
              ? 'bg-destructive/12 text-destructive hover:bg-destructive/18'
              : 'bg-worktree-sidebar-accent/70 text-worktree-sidebar-foreground hover:bg-worktree-sidebar-accent'
          )}
        >
          <PopoverTrigger asChild>
            <button
              type="button"
              title={refusal ?? detail}
              aria-label={label}
              className={SIDEBAR_UPDATE_PILL_TRIGGER_CLASS}
            >
              <Icon className={cn('size-3.5 shrink-0', iconClass)} />
              <span className="truncate font-medium">{label}</span>
            </button>
          </PopoverTrigger>
          {action && (
            <Button
              type="button"
              size="xs"
              variant={failed ? 'destructive-chip' : 'outline'}
              disabled={action.disabled}
              onClick={action.run}
            >
              {action.label}
            </Button>
          )}
        </div>
        <PopoverContent
          tone="panel"
          side="top"
          align="start"
          sideOffset={6}
          aria-label={t('statusBar.attention.updates', 'Updates')}
          className="flex w-80 max-w-[calc(100vw-1rem)] flex-col"
        >
          <div className="flex flex-col gap-1 px-3 py-2.5">
            <span className="text-[13px]">
              {t('settings.customUpdate.productName', 'Orca Custom')}
            </span>
            <p className="text-xs text-muted-foreground">{detail}</p>
            {refusal && <p className="text-xs text-status-warning-text">{refusal}</p>}
          </div>
          {canDismiss && (
            <div className="flex shrink-0 items-center justify-end bg-muted/30 px-2 py-1.5">
              <Button
                type="button"
                variant="ghost-muted"
                size="xs"
                onClick={() => {
                  setOpen(false)
                  dismissCustomUpdate('pill', custom)
                }}
              >
                {t('updates.installOnQuit.later', 'Later')}
              </Button>
            </div>
          )}
        </PopoverContent>
      </Popover>
    </div>
  )
}
