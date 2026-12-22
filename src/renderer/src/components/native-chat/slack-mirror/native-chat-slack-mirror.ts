// A bot chat's past Slack thread, read once per chat from the bot home's links, for its message rows; rows read their own post from it, so no row subscribes to anything.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import {
  useConfirmationDialog,
  type ConfirmationDialogContextValue
} from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { botHostTarget } from '@/lib/bot-hosts'
import { onBotsChanged } from '@/lib/bots-changed-window-event'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import { readFolderFromHost } from '@/store/folder-workspaces/folder-workspace-host-read'
import type { Bot } from '../../../../../shared/bot-types'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import type { ExternalConversationLink } from '../../../../../shared/connectors/external-conversation-link'
import { slackMirrorAvailable } from '../../../../../shared/connectors/slack-mirror-state'
import { selectFolderWorkspaceOnHost } from '../../../store/folder-workspaces/folder-workspace-record-index'

export type NativeChatSlackMirror = {
  botName: string
  link: ExternalConversationLink
  /** Some message of this chat is in the thread. */
  anyPosted: boolean
}

export const NativeChatSlackMirrorContext = createContext<NativeChatSlackMirror | null>(null)

export function useNativeChatSlackMirrorContext(): NativeChatSlackMirror | null {
  return useContext(NativeChatSlackMirrorContext)
}

/** The chat's Slack thread link, when it is a bot's; null otherwise. */
export function useNativeChatSlackMirror(
  bot: Bot | null,
  sessionId: string,
  isVisible: boolean
): NativeChatSlackMirror | null {
  const stored = useAppStore((state) =>
    bot
      ? mirrorLinkOf(
          selectFolderWorkspaceOnHost(state, bot.folderWorkspaceId, bot.hostId),
          sessionId
        )
      : null
  )
  const botName = bot?.name ?? ''
  // Keyed on what the chat shows, as plain values: a re-read bot or a rewritten workspace record
  // with the same link facts must not re-render every row of the chat.
  const linkJson = useLinkReadOnThreadChanges(
    bot,
    sessionId,
    isVisible,
    stored ? JSON.stringify(stored) : null
  )
  return useMemo(() => {
    if (!linkJson) {
      return null
    }
    const kept: ExternalConversationLink = JSON.parse(linkJson)
    return {
      botName,
      link: kept,
      anyPosted: Object.values(kept.mirrorPosts ?? {}).some((post) => post.state === 'posted')
    }
  }, [linkJson, botName])
}

function mirrorLinkOf(
  folder: FolderWorkspace | null | undefined,
  sessionId: string
): ExternalConversationLink | null {
  return (
    folder?.externalConversations?.find(
      (entry) => entry.sessionId === sessionId && slackMirrorAvailable(entry)
    ) ?? null
  )
}

// The host announces link writes only by a threads notice, so a shown chat reads its own link
// into local state on show and on that notice; keeping it out of the store spares the folder catalog.
function useLinkReadOnThreadChanges(
  bot: Pick<Bot, 'id' | 'hostId' | 'folderWorkspaceId'> | null,
  sessionId: string,
  isVisible: boolean,
  stored: string | null
): string | null {
  const botId = bot?.id ?? null
  const hostId = bot?.hostId ?? null
  const folderId = bot?.folderWorkspaceId ?? null
  const [read, setRead] = useState<{ key: string; json: string | null } | null>(null)
  const key = `${hostId}\0${botId}\0${folderId}\0${sessionId}`
  const linkJson = read?.key === key ? read.json : stored
  const latest = useRef(0)
  const readLink = useCallback((): void => {
    if (!botId || !hostId || !folderId) {
      return
    }
    const mine = ++latest.current
    const readIntoChat = async (): Promise<void> => {
      const folder = await readFolderFromHost(
        folderId,
        runtimeTargetEnvironmentId(botHostTarget(hostId))
      )
      const link = mirrorLinkOf(folder, sessionId)
      const json = link ? JSON.stringify(link) : null
      if (mine === latest.current) {
        setRead((prev) => (prev?.key === key && prev.json === json ? prev : { key, json }))
      }
    }
    readIntoChat().catch(() => {})
  }, [key, botId, hostId, folderId, sessionId])
  // stored is a re-read trigger: a newer catalog list is checked against the host too.
  useEffect(() => {
    if (isVisible) {
      readLink()
    }
  }, [readLink, isVisible, stored])
  useEffect(() => {
    if (!isVisible || !botId || !hostId) {
      return
    }
    return onBotsChanged(readLink, hostId, { botId, kinds: ['threads'] })
  }, [readLink, isVisible, botId, hostId])
  return linkJson
}

/** The confirm a rewind asks with: in a chat that posted to Slack it says those posts stay. */
export function useNativeChatRewindConfirm(): ConfirmationDialogContextValue {
  const confirm = useConfirmationDialog()
  const anyPosted = useNativeChatSlackMirrorContext()?.anyPosted === true
  return useCallback(
    (options) =>
      confirm(
        anyPosted
          ? {
              ...options,
              details: translate(
                'components.native-chat.slackMirror.rewindStays',
                'Messages already in Slack stay there.'
              )
            }
          : options
      ),
    [confirm, anyPosted]
  )
}
