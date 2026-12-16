import { useEffect } from 'react'
import { Minus } from 'lucide-react'
import { usePrefersReducedMotion } from '@/hooks/theme/usePrefersReducedMotion'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { Button } from '../../ui/button'
import { Card } from '../../ui/card'
import {
  cancelCustomUpdate,
  checkCustomUpdate,
  customStageStep,
  customStageText,
  customUpdateError,
  customUpdateKey,
  customUpdateTarget,
  customUpdateText,
  dismissCustomUpdate,
  isCustomUpdateCardVisible,
  prepareCustomUpdate,
  readCustomUpdate,
  restartToCustomUpdate,
  useCustomUpdateUi
} from './custom-update-model'

/** Orca Custom's update notice; it never restarts without the click on its restart button. */
export function CustomUpdateCard(): React.JSX.Element | null {
  const t = useTranslate()
  const custom = useAppStoreKey('updateStatus', readCustomUpdate)
  const ui = useCustomUpdateUi()
  const reducedMotion = usePrefersReducedMotion()
  const visible = isCustomUpdateCardVisible(custom, ui)
  const settled = visible && custom?.phase === 'current'
  useEffect(() => {
    if (!settled) {
      return
    }
    const timer = window.setTimeout(() => dismissCustomUpdate('card', custom), 3000)
    return () => window.clearTimeout(timer)
  }, [settled, custom])
  if (!visible || !custom) {
    return null
  }
  const { phase } = custom
  const version = custom.version ?? ''
  const target = customUpdateTarget(custom)
  const refusal = ui.refusal?.key === customUpdateKey(custom) ? ui.refusal.text : null
  const close = () => dismissCustomUpdate('card', custom)

  const title =
    phase === 'current'
      ? t('settings.customUpdate.current', 'Up to date')
      : phase === 'available'
        ? t('settings.customUpdate.availableTitle', 'Update available')
        : phase === 'building'
          ? t('settings.customUpdate.buildingTitle', 'Preparing update')
          : phase === 'installing'
            ? t('settings.customUpdate.installing', 'Restarting to update…')
            : phase === 'ready'
              ? t('settings.customUpdate.readyTitle', 'Ready to update')
              : t('settings.customUpdate.failedTitle', "Update didn't finish")
  const stage = phase === 'building' ? customStageText(custom.stage, t) : ''
  const body =
    phase === 'building'
      ? t(
          'settings.customUpdate.buildingBody',
          'Orca Custom {{version}} is being prepared in the background. You can keep working.',
          { version }
        )
      : phase === 'installing'
        ? ''
        : phase === 'error'
          ? [
              customUpdateError(custom, t),
              target &&
                t('settings.customUpdate.readyStill', 'Version {{version}} is still ready.', {
                  version
                })
            ]
              .filter(Boolean)
              .join(' ')
          : customUpdateText(custom, t)

  // Motion lives on a wrapper: <Card> owns its own styling.
  return (
    <div className={reducedMotion ? undefined : 'animate-update-card-enter'}>
      <Card
        size="notice"
        role="complementary"
        aria-label={title}
        aria-live="polite"
        tabIndex={-1}
        data-custom-update-card={phase}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && phase !== 'installing') {
            event.preventDefault()
            close()
          }
        }}
        className="relative"
      >
        <div className="flex flex-col gap-3 p-4">
          <div className="flex items-start justify-between gap-2">
            <h3 className="text-sm font-semibold">{title}</h3>
            {phase !== 'installing' && (
              <Button
                variant="ghost"
                size="icon"
                className="size-7 shrink-0 min-w-[44px] min-h-[44px] -m-2"
                onClick={close}
                aria-label={t('auto.components.UpdateCard.8acbdd3961', 'Minimize to status bar')}
              >
                <Minus className="size-3.5" />
              </Button>
            )}
          </div>
          {body && <p className="text-sm text-muted-foreground">{body}</p>}
          {stage && (
            <p className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>{stage}…</span>
              <span className="tabular-nums">{customStageStep(custom.stage)}</span>
            </p>
          )}
          {refusal && <p className="text-xs text-status-warning-text">{refusal}</p>}
          {phase === 'building' && (
            <Button variant="outline" size="sm" className="w-full" onClick={cancelCustomUpdate}>
              {t('settings.customUpdate.cancel', 'Cancel')}
            </Button>
          )}
          {phase === 'available' && (
            <Button size="sm" className="w-full" onClick={prepareCustomUpdate}>
              {t('settings.customUpdate.prepare', 'Prepare')}
            </Button>
          )}
          {target && (
            <div className="flex gap-2">
              <Button variant="outline" size="sm" className="flex-1" onClick={close}>
                {t('updates.installOnQuit.later', 'Later')}
              </Button>
              <Button
                size="sm"
                className="flex-1"
                disabled={ui.restarting}
                onClick={() => restartToCustomUpdate(custom, t)}
              >
                {t('settings.customUpdate.restart', 'Restart and update')}
              </Button>
            </div>
          )}
          {phase === 'error' && !target && (
            <Button variant="outline" size="sm" className="w-full" onClick={checkCustomUpdate}>
              {t('settings.customUpdate.retry', 'Try again')}
            </Button>
          )}
        </div>
      </Card>
    </div>
  )
}
