import { useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useMountedRef } from '@/hooks/useMountedRef'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useHostBots } from '@/lib/bot-catalog'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { botPackageName, type BotOwnedShare } from '../../../../../shared/bots/bot-share-status'
import type { SkillCloudOperation } from '../../../../../shared/skills/sharing/skill-cloud-contract'
import { Button } from '../../ui/button'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { StopBotLinkDialog } from './StopBotLinkDialog'

// Always this computer: the links belong to the account signed in here.
const THIS_COMPUTER = { kind: 'local' } as const
const DATE: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' }

type LinksView =
  | { kind: 'idle' | 'loading' | 'signed-out' | 'expired' | 'failed' }
  | { kind: 'ready'; shares: BotOwnedShare[] }

/**
 * Bot links published before sharing was removed, so each can still be stopped. Reading them asks
 * Orca Cloud, so nothing is requested until the user presses View.
 */
export function PublishedBotLinks(): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const mountedRef = useMountedRef()
  const viewButtonRef = useRef<HTMLButtonElement>(null)
  const [view, setView] = useState<LinksView>({ kind: 'idle' })
  // Names for the rows, from this computer's bots only.
  const bots = useHostBots(LOCAL_EXECUTION_HOST_ID, view.kind === 'ready')
  const [stopping, setStopping] = useState<{ id: string; name: string } | null>(null)

  const load = async (): Promise<void> => {
    setView({ kind: 'loading' })
    const next = await readLinks()
    if (mountedRef.current) {
      setView(next)
    }
  }

  const stop = async (shareId: string, name: string): Promise<string | null> => {
    const failure = t(
      'auto.components.settings.RuntimePairingUrlGenerator.e8d83f2b0f',
      'Failed to revoke shared access.'
    )
    const result = await callRuntimeRpc<SkillCloudOperation<boolean>>(
      THIS_COMPUTER,
      'bots.share.stop',
      { shareId }
    ).catch(() => null)
    if (!result) {
      return failure
    }
    if (result.status !== 'ok') {
      return result.status === 'reconnect-required'
        ? t(
            'auto.components.settings.orcaAccount.reconnectRequired',
            'Your session expired. Sign in again to use cloud features.'
          )
        : t('components.settings.wslHosts.account.signedOutHeading', 'Signed out of Orca')
    }
    // False means the link was already stopped elsewhere; either way it no longer works.
    toast.success(
      result.value
        ? t('bots.share.stopped', 'Stopped sharing {{name}}', { name })
        : t(
            'auto.components.settings.RuntimePairingUrlGenerator.d797f516b1',
            'Shared access was already revoked.'
          )
    )
    if (mountedRef.current) {
      setView((current) =>
        current.kind === 'ready'
          ? { kind: 'ready', shares: current.shares.filter((share) => share.id !== shareId) }
          : current
      )
      setStopping(null)
    }
    return null
  }

  const message =
    view.kind === 'failed'
      ? t(
          'auto.components.settings.RuntimePairingUrlGenerator.1b4e0bbcc5',
          'Failed to load shared access grants.'
        )
      : view.kind === 'signed-out'
        ? t('components.settings.wslHosts.account.signedOutHeading', 'Signed out of Orca')
        : view.kind === 'expired'
          ? t(
              'auto.components.settings.orcaAccount.reconnectRequired',
              'Your session expired. Sign in again to use cloud features.'
            )
          : view.kind === 'loading'
            ? t('bots.share.loadingLinks', 'Loading shared links…')
            : view.kind === 'ready' && view.shares.length === 0
              ? t(
                  'auto.components.settings.RuntimeAccessGrantList.noActiveLinks',
                  'No active links.'
                )
              : null
  const retry = view.kind === 'failed' || view.kind === 'signed-out' || view.kind === 'expired'

  return (
    <SettingsGroup bodyClassName="py-4">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <h3 className="text-sm font-medium">
              {t('settings.bots.title', 'Bots')}
              {' · '}
              {t('settings.sharedLinks.title', 'Shared links')}
            </h3>
            <p className="text-xs text-muted-foreground">
              {t('settings.sharedLinks.description', "Links you've published.")}
            </p>
          </div>
          <Button
            ref={viewButtonRef}
            type="button"
            variant="outline"
            size="xs"
            className="shrink-0"
            disabled={view.kind === 'loading'}
            onClick={() => void load()}
          >
            {view.kind === 'loading' ? <Loader2 className="animate-spin" /> : null}
            {retry
              ? t('auto.components.settings.serverList.retry', 'Retry')
              : t('bots.share.view', 'View')}
          </Button>
        </div>
        {message ? (
          <p
            role={view.kind === 'failed' ? 'alert' : 'status'}
            className={
              view.kind === 'failed' ? 'text-xs text-destructive' : 'text-xs text-muted-foreground'
            }
          >
            {message}
          </p>
        ) : null}
        {view.kind === 'ready' && view.shares.length > 0 ? (
          <ul className="space-y-2">
            {view.shares.map((share) => {
              const name =
                bots.find((bot) => botPackageName(bot.id) === share.name)?.name ??
                share.displayName ??
                share.name
              const created = new Date(share.createdAt)
              return (
                <li
                  key={share.id}
                  className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="truncate text-sm font-medium">{name}</div>
                    <div className="font-mono text-[11px] text-muted-foreground wrap-anywhere">
                      {share.url}
                    </div>
                    {Number.isNaN(created.getTime()) ? null : (
                      <div className="text-xs text-muted-foreground">
                        {uiDateTimeFormat(DATE, intlLocale).format(created)}
                      </div>
                    )}
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="shrink-0"
                    aria-label={t(
                      'auto.components.mobile.MobileHero.34f878d04f',
                      'Revoke {{value0}}',
                      {
                        value0: name
                      }
                    )}
                    onClick={() => setStopping({ id: share.id, name })}
                  >
                    {t('auto.components.settings.RuntimeAccessGrantList.revoke', 'Revoke')}
                  </Button>
                </li>
              )
            })}
          </ul>
        ) : null}
      </div>
      {stopping ? (
        <StopBotLinkDialog
          name={stopping.name}
          onStop={() => stop(stopping.id, stopping.name)}
          onCancel={() => setStopping(null)}
          // The revoked row's own button is gone by then.
          returnFocusTo={() => viewButtonRef.current}
        />
      ) : null}
    </SettingsGroup>
  )
}

async function readLinks(): Promise<LinksView> {
  const result = await callRuntimeRpc<SkillCloudOperation<BotOwnedShare[]>>(
    THIS_COMPUTER,
    'bots.share.status',
    {}
  ).catch(() => null)
  if (!result) {
    return { kind: 'failed' }
  }
  if (result.status === 'ok') {
    return { kind: 'ready', shares: result.value }
  }
  return { kind: result.status === 'reconnect-required' ? 'expired' : 'signed-out' }
}
