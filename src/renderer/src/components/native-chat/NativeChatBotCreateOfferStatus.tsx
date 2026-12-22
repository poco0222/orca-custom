import { useTranslate } from '@/i18n/use-translate'
import type { BotCreateOfferView } from '../../../../shared/bots/bot-create-offer-view'
import { botCreateOfferSay } from './bot-create-offer-copy'
import { NativeChatCardStatus } from './NativeChatCardFrame'

/** Where a new-bot card stands; nothing while it can still be created. */
export function NativeChatBotCreateOfferStatus({
  line,
  retired
}: {
  line: BotCreateOfferView['line']
  /** Its template is gone, so the open card is only for reading. */
  retired: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  if (retired) {
    return (
      <NativeChatCardStatus tone="muted">
        {t('components.integrations.statusUnavailable', 'Unavailable')}
      </NativeChatCardStatus>
    )
  }
  return line.kind === 'purpose' ? null : (
    <NativeChatCardStatus tone={line.kind === 'created' ? 'success' : 'muted'}>
      {line.kind === 'created' ? botCreateOfferSay(t)('created') : line.text}
    </NativeChatCardStatus>
  )
}
