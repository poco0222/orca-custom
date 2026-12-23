import { useCallback, useSyncExternalStore } from 'react'
import { chatPaneKeySessionId } from '../../../../../shared/agent-session/view/chat-pane-address'
import type { AgentSessionOutputRate } from '../../../../../shared/agent-session/agent-session-wire'
import { useAppStoreFieldsWhen } from '@/store/use-app-store-keys'
import { ownerInputs } from '@/components/native-chat/session/status/structured-agent-session-tab-owner-cache'
import { structuredTabsShowingConversation } from '@/components/native-chat/session/status/structured-agent-session-tabs'
import {
  structuredAgentSessionOwnerForTab,
  structuredAgentSessionTargetForHost
} from '../session-ownership/structured-agent-session-owner'
import { getStructuredAgentSessionStatusFeed } from './structured-agent-session-status-feed'

export function useSessionOutputRate(paneKey: string | null): AgentSessionOutputRate | null {
  const id = paneKey && chatPaneKeySessionId(paneKey)
  const host = useAppStoreFieldsWhen(
    Boolean(id),
    ownerInputs,
    (state) => {
      if (!paneKey || !state.unifiedTabsByWorktree) {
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
      return owner ?? null
    },
    null
  )
  const target = structuredAgentSessionTargetForHost(host)
  const feed = target && getStructuredAgentSessionStatusFeed(target)
  return useSyncExternalStore(
    useCallback(
      (notify) =>
        id && feed?.outputRates ? feed.outputRates.subscribeSession(id, notify) : () => {},
      [feed, id]
    ),
    () => (id && feed?.outputRates ? feed.outputRates.read(id) : null)
  )
}
