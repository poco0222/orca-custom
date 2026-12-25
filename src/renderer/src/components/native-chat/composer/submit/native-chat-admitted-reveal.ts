import { agentJournalSubmissionKey } from '../../../../../../shared/agent-session/journal/agent-session-journal-item-key'
import { getStructuredAgentSessionPendingSends } from '../../session/structured/delivery/structured-agent-session-pending-sends'
import type { NativeChatStructuredComposerTransport } from './native-chat-structured-composer-transport'

/** Call at the press; run the result as the message is admitted. It names that message by the pending
 *  send it made, which also covers a starting chat, whose launch takes the message itself. */
export function captureNativeChatAdmittedReveal({
  sessionId,
  captureAdmittedReveal,
  onSubmitted
}: NativeChatStructuredComposerTransport): () => void {
  const reveal = captureAdmittedReveal?.()
  const before = new Set(
    getStructuredAgentSessionPendingSends(sessionId).map((entry) => entry.clientMessageId)
  )
  return () => {
    if (!reveal) {
      onSubmitted?.()
      return
    }
    const sent = getStructuredAgentSessionPendingSends(sessionId).at(-1)
    reveal(
      sent && !before.has(sent.clientMessageId)
        ? agentJournalSubmissionKey(sent.clientMessageId)
        : undefined
    )
  }
}
