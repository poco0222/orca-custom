import { CircleUserRound } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { Card } from '../ui/card'
import { NoticeCloseButton } from '../ui/notice-close-button'
import { OrcaSignInButton, OrcaSignInWaitNotice } from '../orca-profiles/OrcaSignInProgress'

export function UnexpectedSignoutCardBody({
  email,
  canConnect,
  onDismiss
}: {
  email: string | null
  canConnect: boolean
  onDismiss: () => void
}): React.JSX.Element {
  const t = useTranslate()

  return (
    <div>
      <Card
        size="notice"
        className="relative"
        role="complementary"
        aria-live="polite"
        aria-labelledby="unexpected-signout-heading"
      >
        <NoticeCloseButton
          label={t('auto.components.UnexpectedSignoutCard.3e8f5c2a91', 'Dismiss')}
          onClick={onDismiss}
        />
        <div className="flex flex-col gap-2.5 p-3.5">
          <div className="flex items-center gap-2">
            <CircleUserRound className="size-4 text-muted-foreground" />
            <h3 id="unexpected-signout-heading" className="text-sm font-semibold">
              {t('auto.components.UnexpectedSignoutCard.9f2c1a4b7d', "You've been signed out")}
            </h3>
          </div>

          <p className="text-sm text-muted-foreground">
            {t(
              'auto.components.settings.orcaAccount.reconnectRequired',
              'Your session expired. Sign in again to use cloud features.'
            )}
          </p>
          {email ? <p className="text-xs text-muted-foreground wrap-anywhere">{email}</p> : null}

          <div className="mt-0.5 flex gap-2">
            <OrcaSignInButton variant="default" size="sm" className="flex-1" disabled={!canConnect}>
              {t('auto.components.UnexpectedSignoutCard.c5b3e8a17d', 'Sign in to Orca')}
            </OrcaSignInButton>
          </div>
          <OrcaSignInWaitNotice />
        </div>
      </Card>
    </div>
  )
}
