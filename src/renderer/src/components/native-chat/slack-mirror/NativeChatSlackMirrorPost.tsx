// The "You · Slack" tag on a past Orca-typed message that was posted to its chat's Slack thread (just
// "Slack" beside another person's sender tag).
import { useTranslate } from '@/i18n/use-translate'
import {
  slackMirrorPostedAsker,
  slackMirrorView
} from '../../../../../shared/connectors/slack-mirror-state'
import { NativeChatConnectorAskerTag } from '../NativeChatConnectorAskerTag'
import { useNativeChatSlackMirrorContext } from './native-chat-slack-mirror'

/** Whether the message went to the chat's Slack thread. */
export function useNativeChatSlackPosted(itemId: string): boolean {
  return useNativeChatSlackMirrorContext()?.link.mirrorPosts?.[itemId]?.state === 'posted'
}

export function NativeChatSlackMirrorTag({
  nameless = false
}: {
  nameless?: boolean
}): React.JSX.Element | null {
  const mirror = useNativeChatSlackMirrorContext()
  const t = useTranslate()
  if (!mirror) {
    return null
  }
  const { short } = slackMirrorView(mirror.link, mirror.botName)
  return (
    <NativeChatConnectorAskerTag
      asker={slackMirrorPostedAsker(mirror.link)}
      postedFrom={t(short.key, short.text, short.values)}
      nameless={nameless}
    />
  )
}
