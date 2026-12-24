import { useCallback, useEffect, useSyncExternalStore } from 'react'
import { chatPaneKeySessionId } from '../../../../../shared/agent-session/view/chat-pane-address'
import type { AgentSessionOutputRate } from '../../../../../shared/agent-session/agent-session-wire'
import { useAppStoreFieldsWhen } from '@/store/use-app-store-keys'
import { ownerInputs } from '@/components/native-chat/session/status/structured-agent-session-tab-owner-cache'
import { structuredTabsShowingConversation } from '@/components/native-chat/session/status/structured-agent-session-tabs'
import {
  resolveStructuredAgentSessionOwner,
  structuredAgentSessionOwnerForTab,
  structuredAgentSessionTargetForHost
} from '../session-ownership/structured-agent-session-owner'
import { getStructuredAgentSessionStatusFeed } from './structured-agent-session-status-feed'

export function useSessionOutputRate(
  paneKey: string,
  worktreeId: string
): AgentSessionOutputRate | null {
  const id = chatPaneKeySessionId(paneKey)
  const host = useAppStoreFieldsWhen(
    Boolean(id),
    ownerInputs,
    (state) => {
      if (!state.unifiedTabsByWorktree) {
        return null
      }
      let owner: ReturnType<typeof structuredAgentSessionOwnerForTab> | undefined
      for (const tab of structuredTabsShowingConversation(state.unifiedTabsByWorktree, paneKey)) {
        const next = structuredAgentSessionOwnerForTab(state, tab)
        if (owner !== undefined && owner !== next) {
          return null
        }
        owner = next
      }
      // A dispatched chat has no tab until someone opens it; its workspace names its host.
      return owner === undefined ? resolveStructuredAgentSessionOwner(state, worktreeId) : owner
    },
    null
  )
  const target = structuredAgentSessionTargetForHost(host)
  const feed = target && getStructuredAgentSessionStatusFeed(target)
  // With no chat tab open, nothing else keeps this host's feed listening.
  useEffect(() => feed?.activate(), [feed])
  return useSyncExternalStore(
    useCallback(
      (notify) =>
        id && feed?.outputRates ? feed.outputRates.subscribeSession(id, notify) : () => {},
      [feed, id]
    ),
    () => (id && feed?.outputRates ? feed.outputRates.read(id) : null)
  )
}
