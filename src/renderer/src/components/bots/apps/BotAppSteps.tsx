// The step after Add that is neither Orca's own connector setup nor an app by URL: Webhooks (set up in chat).
import React from 'react'
import { Webhook } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../../shared/bot-types'
import { BotAppLogo } from './BotAppRow'
import { BotAppStepHeader, BotAppStepHeading } from './BotAppStepParts'

const FORM_BODY = 'px-6 pt-1 pb-6'

export function WebhooksStep({
  bot,
  onBack,
  onClose,
  onSetUp
}: {
  bot: Bot
  onBack: () => void
  onClose: () => void
  onSetUp: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <>
      <BotAppStepHeader onBack={onBack} onClose={onClose} />
      <div className={FORM_BODY}>
        <BotAppStepHeading
          logo={<BotAppLogo icon={<Webhook className="size-6.5" />} size="lg" />}
          title={t('bots.apps.webhooks.title', 'Add Webhooks')}
          line={t('bots.apps.webhooks.line', 'Events from any tool or script')}
        />
        <p className="text-sm">
          {t(
            'bots.apps.webhooks.how',
            '{{bot}} sets this up with you in chat: it asks what should start it, then gives you the address to call.',
            { bot: bot.name }
          )}
        </p>
        <div className="mt-5 flex justify-end">
          <Button size="sm" onClick={onSetUp}>
            {t('bots.connectors.setUpInChat', 'Set up in chat')}
          </Button>
        </div>
      </div>
    </>
  )
}
