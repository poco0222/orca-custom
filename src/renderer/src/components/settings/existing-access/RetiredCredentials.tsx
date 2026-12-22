import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../../ui/button'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import {
  clearRetiredCredential,
  readRetiredCredentials,
  type RetiredCredential,
  type RetiredCredentialsRead
} from './retired-credentials'

/**
 * Keys saved for providers Orca no longer offers, so each can still be cleared. Shows only while one
 * is left or can't be checked; nothing is cleared without the user confirming it.
 */
export function RetiredCredentials(): React.JSX.Element | null {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const mountedRef = useMountedRef()
  const [read, setRead] = useState<RetiredCredentialsRead | null>(null)
  const [busy, setBusy] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    void readRetiredCredentials().then((next) => {
      if (current) {
        setRead(next)
      }
    })
    return () => {
      current = false
    }
  }, [])

  if (!read || (read.saved.length === 0 && read.unreadable.length === 0)) {
    return null
  }

  const kindLabel = (credential: RetiredCredential): string =>
    credential.kind === 'apiKey'
      ? t('auto.components.settings.DeepSeekAccountsSection.keyTitle', 'API key')
      : t('settings.retiredCredentials.sessionCookie', 'Session cookie')

  const retry = async (): Promise<void> => {
    setBusy('retry')
    const next = await readRetiredCredentials()
    if (mountedRef.current) {
      setRead(next)
      setBusy(null)
    }
  }

  const clear = async (credential: RetiredCredential, name: string): Promise<void> => {
    const accepted = await confirm({
      title: t('settings.retiredCredentials.confirmTitle', 'Clear {{name}}?', { name }),
      description: t(
        'settings.retiredCredentials.confirmDescription',
        "It's removed from this computer and can't be recovered. Your {{provider}} account isn't affected.",
        { provider: credential.provider }
      ),
      confirmLabel: t('auto.components.settings.SettingsFormControls.74bcecd5ec', 'Clear'),
      confirmVariant: 'destructive'
    })
    if (!accepted || !mountedRef.current) {
      return
    }
    setBusy(credential.id)
    const cleared = await clearRetiredCredential(credential.id)
    if (cleared) {
      toast.success(t('settings.retiredCredentials.cleared', 'Cleared {{name}}.', { name }))
    } else {
      toast.error(
        t('settings.retiredCredentials.clearFailed', "Couldn't clear {{name}}. Try again.", {
          name
        })
      )
    }
    if (mountedRef.current) {
      if (cleared) {
        setRead(
          (current) =>
            current && {
              ...current,
              saved: current.saved.filter((entry) => entry.id !== credential.id)
            }
        )
      }
      setBusy(null)
    }
  }

  return (
    <SettingsGroup bodyClassName="py-4">
      <div className="space-y-3">
        <div className="space-y-0.5">
          <h3 className="text-sm font-medium">
            {t('settings.retiredCredentials.title', 'Saved keys no longer used')}
          </h3>
          <p className="text-xs text-muted-foreground">
            {t(
              'settings.retiredCredentials.description',
              'Orca no longer uses these. They stay on this computer until you clear them.'
            )}
          </p>
        </div>
        {read.saved.length > 0 ? (
          <ul className="space-y-2">
            {read.saved.map((credential) => {
              const label = kindLabel(credential)
              const name = `${credential.provider} · ${label}`
              return (
                <li
                  key={credential.id}
                  className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="truncate text-sm font-medium">{credential.provider}</div>
                    <div className="text-xs text-muted-foreground">{label}</div>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="shrink-0"
                    disabled={busy !== null}
                    aria-label={t('settings.retiredCredentials.clearLabel', 'Clear {{name}}', {
                      name
                    })}
                    onClick={() => void clear(credential, name)}
                  >
                    {busy === credential.id ? <Loader2 className="animate-spin" /> : null}
                    {t('auto.components.settings.SettingsFormControls.74bcecd5ec', 'Clear')}
                  </Button>
                </li>
              )
            })}
          </ul>
        ) : null}
        {read.unreadable.length > 0 ? (
          <div className="flex items-center justify-between gap-2">
            <p role="alert" className="text-xs text-destructive">
              {t(
                'settings.retiredCredentials.readFailed',
                "Couldn't check for saved keys: {{providers}}",
                { providers: read.unreadable.join(', ') }
              )}
            </p>
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="shrink-0"
              disabled={busy !== null}
              onClick={() => void retry()}
            >
              {busy === 'retry' ? <Loader2 className="animate-spin" /> : null}
              {t('auto.components.settings.serverList.retry', 'Retry')}
            </Button>
          </div>
        ) : null}
      </div>
    </SettingsGroup>
  )
}
